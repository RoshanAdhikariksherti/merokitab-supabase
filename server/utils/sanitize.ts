function escapeHtml(str: string): string {
  const htmlEscapes: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#x27;",
    "/": "&#x2F;",
    "`": "&#x60;",
    "=": "&#x3D;",
  };
  
  return str.replace(/[&<>"'/`=]/g, (char) => htmlEscapes[char] || char);
}

function unescapeHtml(str: string): string {
  const htmlUnescapes: Record<string, string> = {
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&#x27;": "'",
    "&#x2F;": "/",
    "&#x60;": "`",
    "&#x3D;": "=",
  };
  
  return str.replace(/&(?:amp|lt|gt|quot|#x27|#x2F|#x60|#x3D);/g, (entity) => htmlUnescapes[entity] || entity);
}

export function sanitizeInput(input: unknown): unknown {
  if (typeof input === "string") {
    // Escape HTML and remove null bytes
    return escapeHtml(input.replace(/\0/g, "").trim());
  }
  
  if (Array.isArray(input)) {
    return input.map((item) => sanitizeInput(item));
  }
  
  if (input && typeof input === "object") {
    // Use Object.create(null) to avoid prototype pollution entirely for the container
    const sanitized: Record<string, unknown> = Object.create(null);
    for (const [key, value] of Object.entries(input)) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") {
        continue;
      }
      sanitized[key] = sanitizeInput(value);
    }
    return sanitized;
  }
  
  return input;
}

export function stripHtml(input: string): string {
  return escapeHtml(input);
}

export function sanitizeForDisplay(input: string): string {
  return escapeHtml(input);
}

export { escapeHtml, unescapeHtml };
