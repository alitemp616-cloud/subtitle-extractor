import { dialog } from 'electron';
import { shell } from 'electron';

export async function handleSaveFileDialog(
  defaultName: string,
  filters: { name: string; extensions: string[] }[]
): Promise<{ success: boolean; path?: string; error?: string }> {
  const result = await dialog.showSaveDialog({
    defaultPath: defaultName,
    filters,
  });

  if (result.canceled || !result.filePath) {
    return { success: false, error: 'Save canceled' };
  }

  return { success: true, path: result.filePath };
}

export async function handleOpenPath(path: string): Promise<{ success: boolean; error?: string }> {
  try {
    await shell.openPath(path);
    return { success: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { success: false, error: msg };
  }
}
