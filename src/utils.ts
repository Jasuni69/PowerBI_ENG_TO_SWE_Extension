import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';

export interface PlatformInfo {
  suffix: string;   // e.g. "win32-x64", "darwin-arm64"
  exeName: string;  // e.g. "powerbi-modeling-mcp.exe" or "powerbi-modeling-mcp"
}

export function getPlatformInfo(): PlatformInfo | null {
  const platform = process.platform;
  const arch = process.arch;

  if (platform === 'win32') {
    const suffix = arch === 'arm64' ? 'win32-arm64' : 'win32-x64';
    return { suffix, exeName: 'powerbi-modeling-mcp.exe' };
  }

  if (platform === 'darwin') {
    const suffix = arch === 'arm64' ? 'darwin-arm64' : 'darwin-x64';
    return { suffix, exeName: 'powerbi-modeling-mcp' };
  }

  if (platform === 'linux') {
    const suffix = arch === 'arm64' ? 'linux-arm64' : 'linux-x64';
    return { suffix, exeName: 'powerbi-modeling-mcp' };
  }

  return null;
}

/**
 * Scan ~/.vscode/extensions/ for the Power BI Modeling MCP extension.
 * Pattern: analysis-services.powerbi-modeling-mcp-<version>-<platform>
 * Returns path to the server exe, or null if not found.
 */
export function findPowerBIMcpExtension(): string | null {
  const platformInfo = getPlatformInfo();
  if (!platformInfo) {
    return null;
  }

  const extensionsDir = path.join(os.homedir(), '.vscode', 'extensions');
  if (!fs.existsSync(extensionsDir)) {
    return null;
  }

  const prefix = 'analysis-services.powerbi-modeling-mcp-';

  let entries: string[];
  try {
    entries = fs.readdirSync(extensionsDir);
  } catch {
    return null;
  }

  // Find all matching extension folders for this platform
  const matches = entries
    .filter(name =>
      name.startsWith(prefix) && name.endsWith(`-${platformInfo.suffix}`)
    )
    .sort();  // lexicographic sort — latest version last

  if (matches.length === 0) {
    return null;
  }

  // Pick latest version (last after sort)
  const latest = matches[matches.length - 1];
  const exePath = path.join(extensionsDir, latest, 'server', platformInfo.exeName);

  if (!fs.existsSync(exePath)) {
    return null;
  }

  return exePath;
}

/**
 * Extract version string from extension folder name.
 * e.g. "analysis-services.powerbi-modeling-mcp-0.3.1-win32-x64" -> "0.3.1"
 */
export function extractVersion(folderName: string): string | null {
  const match = folderName.match(/powerbi-modeling-mcp-(\d+\.\d+\.\d+)/);
  return match ? match[1] : null;
}
