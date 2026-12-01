const configuredApiBase = import.meta.env.VITE_API_BASE?.trim();
const defaultApiBase = import.meta.env.DEV ? "http://127.0.0.1:8000" : "";

export const API_BASE = (configuredApiBase || defaultApiBase).replace(/\/+$/, "");
