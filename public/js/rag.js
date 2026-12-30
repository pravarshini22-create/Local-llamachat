// ============================================================
// RAG Document API Helper (communicates via Express /api/rag/*)
// ============================================================

export async function fetchRagHealth() {
  try {
    const response = await fetch("/api/rag/health");
    if (!response.ok) {
      return {
        ragConnected: false,
        embeddingReady: false,
        embeddingModel: null,
        embeddingError: "Could not reach the RAG service.",
        documents: 0,
        chunks: 0,
      };
    }
    return await response.json();
  } catch {
    return {
      ragConnected: false,
      embeddingReady: false,
      embeddingModel: null,
      embeddingError: "Could not reach the local server.",
      documents: 0,
      chunks: 0,
    };
  }
}

export async function fetchDocuments() {
  const response = await fetch("/api/rag/documents");
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || "Could not load indexed documents.");
  }
  return data;
}

export async function uploadPdfFiles(fileList, chunkSize, chunkOverlap) {
  const formData = new FormData();
  for (const file of fileList) {
    formData.append("files", file, file.name);
  }
  formData.append("chunk_size", String(chunkSize));
  formData.append("chunk_overlap", String(chunkOverlap));

  const response = await fetch("/api/rag/upload", {
    method: "POST",
    body: formData,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || "Failed to upload and index PDF.");
  }
  return data;
}

export async function deleteDocument(docId) {
  const response = await fetch(`/api/rag/documents/${encodeURIComponent(docId)}`, {
    method: "DELETE",
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || "Failed to remove document.");
  }
  return data;
}
