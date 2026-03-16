import type { Response } from "express";

function escapeHtml(str: unknown): string {
  if (str === null || str === undefined) return "";
  const s = String(str);
  const htmlEscapes: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#x27;",
    "/": "&#x2F;",
  };
  return s.replace(/[&<>"'\/]/g, (char) => htmlEscapes[char] || char);
}

export function sanitizeResponse(obj: unknown): unknown {
  if (obj === null || obj === undefined) return obj;
  
  if (typeof obj === "string") {
    return escapeHtml(obj);
  }
  
  if (Array.isArray(obj)) {
    return obj.map(item => sanitizeResponse(item));
  }
  
  if (typeof obj === "object") {
    const sanitized: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
      sanitized[key] = sanitizeResponse(value);
    }
    return sanitized;
  }
  
  return obj;
}

export function safeJsonSend(res: Response, data: unknown, statusCode = 200): void {
  const sanitized = sanitizeResponse(data);
  res.status(statusCode).json(sanitized);
}
