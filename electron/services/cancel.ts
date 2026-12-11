// One signal shared by the frame-extraction and OCR jobs so the Cancel button can stop whichever is running.
let controller = new AbortController();

export function startJob(): AbortSignal {
  controller = new AbortController();
  return controller.signal;
}

export function cancelJob(): void {
  controller.abort();
}
