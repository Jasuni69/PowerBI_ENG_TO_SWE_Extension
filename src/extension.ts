import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { findPowerBIMcpExtension } from './utils';

const SETUP_FLAG = 'powerbiTranslation.setupComplete';

const TOOLKIT_FILES = [
  'CLAUDE.md',
  'TRANSLATION_PLAYBOOK.md',
  'pbip_translate_display_names.py',
  'pbip_fix_visual_titles.py',
  'translation_map_sv-SE.json',
];

const TOOLKIT_DIRS = [
  'mcp-translation-audit',
];

export function activate(context: vscode.ExtensionContext) {
  // Register manual command
  const disposable = vscode.commands.registerCommand(
    'powerbi-translation.setupWorkspace',
    () => setupWorkspace(context, true)
  );
  context.subscriptions.push(disposable);

  // Auto-setup on first activation with .pbip workspace
  const alreadyRun = context.workspaceState.get<boolean>(SETUP_FLAG, false);
  if (!alreadyRun) {
    setupWorkspace(context, false);
  }
}

export function deactivate() {}

async function setupWorkspace(
  context: vscode.ExtensionContext,
  manual: boolean
): Promise<void> {
  const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
  if (!workspaceFolder) {
    if (manual) {
      vscode.window.showWarningMessage('No workspace folder open.');
    }
    return;
  }

  const workspaceRoot = workspaceFolder.uri.fsPath;

  // Step 1: Find Power BI MCP extension
  const mcpExePath = findPowerBIMcpExtension();
  if (!mcpExePath) {
    const action = await vscode.window.showWarningMessage(
      'Power BI Modeling MCP extension not found. Install it from the VS Code Marketplace first.',
      'Open Marketplace'
    );
    if (action === 'Open Marketplace') {
      vscode.env.openExternal(
        vscode.Uri.parse('https://marketplace.visualstudio.com/items?itemName=analysis-services.powerbi-modeling-mcp')
      );
    }
    return;
  }

  // Step 2: Generate .mcp.json
  const mcpJsonPath = path.join(workspaceRoot, '.mcp.json');
  const auditServerPath = path.join(workspaceRoot, 'mcp-translation-audit', 'server.py')
    .replace(/\\/g, '/');
  const mcpExeForward = mcpExePath.replace(/\\/g, '/');

  const mcpConfig = {
    mcpServers: {
      'powerbi-modeling': {
        type: 'stdio',
        command: mcpExeForward,
        args: ['--start'],
      },
      'powerbi-translation-audit': {
        type: 'stdio',
        command: 'python',
        args: [auditServerPath],
      },
    },
  };

  let writeMcpJson = true;
  if (fs.existsSync(mcpJsonPath)) {
    if (manual) {
      const overwrite = await vscode.window.showWarningMessage(
        '.mcp.json already exists. Overwrite with detected paths?',
        'Overwrite',
        'Skip'
      );
      writeMcpJson = overwrite === 'Overwrite';
    } else {
      writeMcpJson = false;
    }
  }

  if (writeMcpJson) {
    fs.writeFileSync(mcpJsonPath, JSON.stringify(mcpConfig, null, 2) + '\n', 'utf-8');
  }

  // Step 3: Copy bundled toolkit files
  const bundledDir = path.join(context.extensionPath, 'bundled');
  let filesCopied = 0;
  let filesSkipped = 0;

  for (const fileName of TOOLKIT_FILES) {
    const src = path.join(bundledDir, fileName);
    const dest = path.join(workspaceRoot, fileName);

    if (!fs.existsSync(src)) {
      continue;
    }

    const copied = await copyFileWithPrompt(src, dest, manual);
    if (copied) {
      filesCopied++;
    } else {
      filesSkipped++;
    }
  }

  // Step 4: Copy bundled directories
  for (const dirName of TOOLKIT_DIRS) {
    const srcDir = path.join(bundledDir, dirName);
    const destDir = path.join(workspaceRoot, dirName);

    if (!fs.existsSync(srcDir)) {
      continue;
    }

    const result = await copyDirWithPrompt(srcDir, destDir, manual);
    filesCopied += result.copied;
    filesSkipped += result.skipped;
  }

  // Step 5: Mark setup complete
  await context.workspaceState.update(SETUP_FLAG, true);

  // Step 6: Show success
  const mcpNote = writeMcpJson
    ? `Generated .mcp.json (Power BI MCP: ${mcpExeForward})`
    : '.mcp.json already exists (kept)';

  vscode.window.showInformationMessage(
    `Translation workspace ready. ${filesCopied} files copied, ${filesSkipped} skipped. ${mcpNote}. Restart Claude Code to load MCP servers.`
  );
}

/**
 * Copy a file, prompting if destination exists and source is newer.
 * Returns true if file was copied.
 */
async function copyFileWithPrompt(
  src: string,
  dest: string,
  interactive: boolean
): Promise<boolean> {
  if (fs.existsSync(dest)) {
    const srcStat = fs.statSync(src);
    const destStat = fs.statSync(dest);

    // Only prompt if bundled file is newer
    if (srcStat.mtimeMs > destStat.mtimeMs) {
      if (interactive) {
        const choice = await vscode.window.showWarningMessage(
          `${path.basename(dest)} exists and bundled version is newer. Overwrite?`,
          'Overwrite',
          'Skip'
        );
        if (choice !== 'Overwrite') {
          return false;
        }
      } else {
        // Auto mode: don't overwrite existing
        return false;
      }
    } else {
      // Existing is same age or newer — skip
      return false;
    }
  }

  fs.copyFileSync(src, dest);
  return true;
}

/**
 * Copy a directory recursively with per-file prompting.
 */
async function copyDirWithPrompt(
  srcDir: string,
  destDir: string,
  interactive: boolean
): Promise<{ copied: number; skipped: number }> {
  let copied = 0;
  let skipped = 0;

  if (!fs.existsSync(destDir)) {
    fs.mkdirSync(destDir, { recursive: true });
  }

  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);

    if (entry.isDirectory()) {
      // Skip __pycache__ and similar
      if (entry.name === '__pycache__' || entry.name === 'node_modules') {
        continue;
      }
      const sub = await copyDirWithPrompt(srcPath, destPath, interactive);
      copied += sub.copied;
      skipped += sub.skipped;
    } else {
      const fileCopied = await copyFileWithPrompt(srcPath, destPath, interactive);
      if (fileCopied) {
        copied++;
      } else {
        skipped++;
      }
    }
  }

  return { copied, skipped };
}
