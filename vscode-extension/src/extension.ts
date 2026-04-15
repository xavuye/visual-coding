// ============================================================================
// Visual Coding — VS Code Extension
// Opens a WebView showing the visual node graph for any C++ file.
// ============================================================================

import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';

// Import the parser pipeline (bundled by esbuild)
import { parseCpp } from '../../languages/cpp/parser';
import { graphToViewerJson } from '../../src/viewer-export';
import { registerLanguage } from '../../src/core/index';
import { CppEmitter } from '../../languages/cpp/emitter';

// Register the C++ emitter once at module load
registerLanguage(new CppEmitter());

// ── Panel management ──────────────────────────────────────────────────

/** Map from file path → open WebviewPanel */
const panels = new Map<string, vscode.WebviewPanel>();
/** Track the ViewColumn the text editor was in, so we can reopen it there */
const editorColumns = new Map<string, vscode.ViewColumn>();
/** Flag to suppress re-parse when we ourselves write to the file */
let writingFromWebview = false;

// ── Activation ────────────────────────────────────────────────────────

export function activate(context: vscode.ExtensionContext) {
  const openCmd = vscode.commands.registerCommand(
    'visualScripting.openVisualView',
    () => openVisualView(context)
  );

  const closeCmd = vscode.commands.registerCommand(
    'visualScripting.openDefaultView',
    () => openDefaultView()
  );

  // Re-parse when the user saves a C++ file that has an open panel
  // (skip if the save was triggered by auto-sync from the WebView)
  const onSave = vscode.workspace.onDidSaveTextDocument(doc => {
    if (writingFromWebview) return;
    const panel = panels.get(doc.uri.fsPath);
    if (!panel) return;
    const graph = parseFile(doc.getText(), filenameBase(doc.uri.fsPath));
    panel.webview.postMessage({ type: 'loadGraph', data: graph });
  });

  context.subscriptions.push(openCmd, closeCmd, onSave);
}

export function deactivate() {}

// ── Open Default View (switch back to code) ───────────────────────────

function openDefaultView() {
  // Find which file's panel is currently active/visible
  for (const [filePath, panel] of panels) {
    if (panel.active) {
      const col = editorColumns.get(filePath) ?? vscode.ViewColumn.Active;
      panel.dispose(); // closes the WebView
      // Re-open the text editor in the same column
      vscode.window.showTextDocument(vscode.Uri.file(filePath), { viewColumn: col });
      return;
    }
  }
}

// ── Core command ──────────────────────────────────────────────────────

async function openVisualView(context: vscode.ExtensionContext) {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    vscode.window.showErrorMessage('Open a C++ file first.');
    return;
  }

  const doc = editor.document;
  const filePath = doc.uri.fsPath;
  if (!/\.(cpp|c|h|hpp)$/i.test(filePath)) {
    vscode.window.showErrorMessage('Visual Coding works with .cpp / .c / .h / .hpp files.');
    return;
  }

  // If a panel for this file is already open, just reveal it
  const existing = panels.get(filePath);
  if (existing) {
    existing.reveal();
    return;
  }

  // Remember which column the text editor is in so we can restore it later
  const column = editor.viewColumn ?? vscode.ViewColumn.Active;
  editorColumns.set(filePath, column);

  const title = path.basename(filePath);
  const panel = vscode.window.createWebviewPanel(
    'visualCodingView',
    title,
    { viewColumn: column, preserveFocus: false },
    {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')],
      retainContextWhenHidden: true,
    }
  );

  // Use the same file-type icon VS Code shows for that extension
  const ext = path.extname(filePath).slice(1).toLowerCase(); // "cpp", "h", etc.
  const iconLight = vscode.Uri.joinPath(context.extensionUri, 'media', 'icon.png');
  const iconDark = vscode.Uri.joinPath(context.extensionUri, 'media', 'icon.png');
  panel.iconPath = { light: iconLight, dark: iconDark };

  panels.set(filePath, panel);
  panel.onDidDispose(() => {
    panels.delete(filePath);
    editorColumns.delete(filePath);
  });

  // Parse the file and build the initial WebView HTML (graph data embedded)
  const graph = parseFile(doc.getText(), filenameBase(filePath));
  panel.webview.html = buildHtml(panel.webview, context.extensionUri, graph);

  // Handle messages sent back from the WebView
  panel.webview.onDidReceiveMessage(
    async (msg: { type: string; code?: string }) => {
      if (msg.type === 'syncSource' && msg.code) {
        // Auto-sync: write reconstructed source back to file silently
        writingFromWebview = true;
        try {
          const uri = vscode.Uri.file(filePath);
          const edit = new vscode.WorkspaceEdit();
          // Read current file to get full range
          const currentDoc = await vscode.workspace.openTextDocument(uri);
          const fullRange = new vscode.Range(
            currentDoc.positionAt(0),
            currentDoc.positionAt(currentDoc.getText().length)
          );
          edit.replace(uri, fullRange, msg.code);
          await vscode.workspace.applyEdit(edit);
          await currentDoc.save();
        } catch {
          // Silently ignore write errors during auto-sync
        } finally {
          writingFromWebview = false;
        }
      } else if (msg.type === 'openDefaultView') {
        const col = editorColumns.get(filePath) ?? vscode.ViewColumn.Active;
        panel.dispose();
        vscode.window.showTextDocument(vscode.Uri.file(filePath), { viewColumn: col });
      }
    },
    undefined,
    []
  );
}

// ── Parser bridge ─────────────────────────────────────────────────────

function parseFile(sourceCode: string, name: string) {
  try {
    const result = parseCpp(sourceCode);
    result.graph.markDeadCode();
    result.graph.metadata.name = name;
    return graphToViewerJson(result.graph, sourceCode);
  } catch (err) {
    // Return a minimal error graph so the WebView at least shows something
    return {
      name,
      language: 'cpp',
      sourceCode,
      nodes: [],
      edges: [],
      parseError: (err as Error).message,
    };
  }
}

// ── WebView HTML builder ──────────────────────────────────────────────

function buildHtml(
  webview: vscode.Webview,
  extensionUri: vscode.Uri,
  graphData: object
): string {
  const mediaDir = path.join(extensionUri.fsPath, 'media', 'assets');

  // Find the built JS and CSS assets
  let jsFile = '';
  let cssFile = '';
  try {
    const files = fs.readdirSync(mediaDir);
    jsFile = files.find(f => f.endsWith('.js')) ?? '';
    cssFile = files.find(f => f.endsWith('.css')) ?? '';
  } catch {
    return errorPage('Media assets not found. Please reinstall the extension.');
  }

  if (!jsFile) {
    return errorPage('Viewer JS asset not found in extension media folder.');
  }

  const mediaUri = vscode.Uri.joinPath(extensionUri, 'media');
  const jsUri = webview.asWebviewUri(
    vscode.Uri.joinPath(mediaUri, 'assets', jsFile)
  );
  const cssUri = cssFile
    ? webview.asWebviewUri(vscode.Uri.joinPath(mediaUri, 'assets', cssFile))
    : null;

  const graphJson = JSON.stringify(graphData);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy"
    content="default-src 'none';
             style-src ${webview.cspSource} 'unsafe-inline';
             script-src 'unsafe-eval' 'unsafe-inline' ${webview.cspSource};
             font-src ${webview.cspSource} data:;
             img-src ${webview.cspSource} data: blob:;
             worker-src blob:;">
  <title>Visual Scripting</title>
  ${cssUri ? `<link rel="stylesheet" href="${cssUri}">` : ''}
  <style>
    html, body, #root { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; }
  </style>
</head>
<body>
  <div id="root"></div>
  <script>window.GRAPH_DATA = ${graphJson}; window.IS_VSCODE = true;</script>
  <script type="module" src="${jsUri}"></script>
</body>
</html>`;
}

function errorPage(message: string): string {
  return `<!DOCTYPE html><html><body style="font-family:sans-serif;padding:20px;color:#c00">
    <h2>Visual Scripting — Error</h2><p>${message}</p>
  </body></html>`;
}

// ── Helpers ───────────────────────────────────────────────────────────

function filenameBase(filePath: string): string {
  return path.basename(filePath, path.extname(filePath));
}
