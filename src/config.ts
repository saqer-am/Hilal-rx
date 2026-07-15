const configuredApiBase = import.meta.env.VITE_API_BASE?.trim();
const defaultApiBase = import.meta.env.DEV
  ? "http://127.0.0.1:8000"
  : "https://762bacf0-8abb-452b-bd5b-0832dac8bd79-00-1ubrrw2g2ii6c.kirk.replit.dev";

export const API_BASE = (configuredApiBase || defaultApiBase).replace(/\/+$/, "");
