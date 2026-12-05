interface PdfTextChunk {
  str: string;
  x: number;
  y: number;
  width: number;
}

export interface ExtractedPdfContent {
  fullText: string;
  rows: string[][];
  pageCount: number;
}

/**
 * Lazy-loads pdfjs-dist on demand so the initial bundle stays small.
 * Groups PDF text items by line Y coordinate and splits horizontal gaps into table columns.
 */
export async function extractPdfMeasurementLines(
  fileOrBuffer: File | ArrayBuffer
): Promise<ExtractedPdfContent> {
  const [pdfjsLib, workerModule] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);

  if (workerModule?.default) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerModule.default;
  }

  const buffer =
    fileOrBuffer instanceof ArrayBuffer
      ? fileOrBuffer
      : await fileOrBuffer.arrayBuffer();

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useWorkerFetch: false,
  });

  const pdfDoc = await loadingTask.promise;
  const pageCount = pdfDoc.numPages;

  const allLinesText: string[] = [];
  const allTableRows: string[][] = [];

  for (let pageNum = 1; pageNum <= pageCount; pageNum += 1) {
    const page = await pdfDoc.getPage(pageNum);
    const textContent = await page.getTextContent();

    const chunks: PdfTextChunk[] = [];
    for (const item of textContent.items) {
      if ('str' in item && typeof item.str === 'string') {
        const text = item.str.trim();
        if (!text) continue;
        const transform = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
        const x = typeof transform[4] === 'number' ? transform[4] : 0;
        const y = typeof transform[5] === 'number' ? transform[5] : 0;
        const width = typeof item.width === 'number' ? item.width : text.length * 4;
        chunks.push({ str: text, x, y, width });
      }
    }

    // Sort top-to-bottom (higher PDF Y is higher on page), then left-to-right
    chunks.sort((a, b) => {
      if (Math.abs(b.y - a.y) > 3) return b.y - a.y;
      return a.x - b.x;
    });

    const lineGroups: PdfTextChunk[][] = [];
    for (const chunk of chunks) {
      const lastLine = lineGroups[lineGroups.length - 1];
      if (!lastLine || Math.abs(lastLine[0].y - chunk.y) > 3.5) {
        lineGroups.push([chunk]);
      } else {
        lastLine.push(chunk);
      }
    }

    for (const line of lineGroups) {
      line.sort((a, b) => a.x - b.x);
      const cells: string[] = [];
      let currentCell = '';
      let prevRightEdge = -1;

      for (const chunk of line) {
        if (prevRightEdge < 0) {
          currentCell = chunk.str;
        } else {
          const gap = chunk.x - prevRightEdge;
          // Distinct horizontal gap indicates a new table column in PDF measurements
          if (gap > 14) {
            cells.push(currentCell.trim());
            currentCell = chunk.str;
          } else {
            currentCell = `${currentCell} ${chunk.str}`.trim();
          }
        }
        prevRightEdge = chunk.x + chunk.width;
      }

      if (currentCell.trim()) {
        cells.push(currentCell.trim());
      }

      if (cells.length > 0) {
        allTableRows.push(cells);
        allLinesText.push(cells.join('  '));
      }
    }
  }

  return {
    fullText: allLinesText.join('\n'),
    rows: allTableRows,
    pageCount,
  };
}
