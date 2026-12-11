import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

export interface DependencyStatus {
  name: string;
  command: string;
  installed: boolean;
  version: string | null;
  path: string | null;
  installInstructions: string;
}

const DEPENDENCIES = [
  {
    name: 'yt-dlp',
    command: 'yt-dlp',
    instructions: 'brew install yt-dlp',
  },
  {
    name: 'ffmpeg',
    command: 'ffmpeg',
    instructions: 'brew install ffmpeg',
  },
  {
    name: 'ffprobe',
    command: 'ffprobe',
    instructions: 'brew install ffmpeg',
  },
  {
    name: 'tesseract',
    command: 'tesseract',
    instructions: 'brew install tesseract',
  },
];

async function checkCommand(cmd: string): Promise<{ installed: boolean; version: string | null; path: string | null }> {
  try {
    // ffmpeg/ffprobe only accept the single-dash form and exit non-zero on --version
    const flag = cmd.startsWith('ff') ? '-version' : '--version';
    const { stdout } = await execFileAsync(cmd, [flag], { timeout: 5000 });
    const version = stdout.trim().split('\n')[0];
    const pathResult = await execFileAsync('which', [cmd], { timeout: 5000 }).catch(() => ({ stdout: '' }));
    return { installed: true, version, path: pathResult.stdout.trim() || null };
  } catch {
    return { installed: false, version: null, path: null };
  }
}

export async function checkDependencies(): Promise<{
  isMac: boolean;
  dependencies: DependencyStatus[];
  allInstalled: boolean;
}> {
  const isMac = process.platform === 'darwin';
  const results: DependencyStatus[] = [];

  for (const dep of DEPENDENCIES) {
    const check = await checkCommand(dep.command);
    results.push({
      name: dep.name,
      command: dep.command,
      installed: check.installed,
      version: check.version,
      path: check.path,
      installInstructions: dep.instructions,
    });
  }

  const allInstalled = results.every((d) => d.installed);

  return { isMac, dependencies: results, allInstalled };
}
