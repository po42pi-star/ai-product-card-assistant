export type Scenario = "create" | "improve" | "photo";

export type Fact = { label: string; value: string };
export type Source = {
  name: string;
  notes: string;
  original: string;
  category: string;
  platform: string;
  audience: string;
  style: string;
  facts: Fact[];
};
export type Card = {
  title: string;
  short: string;
  full: string;
  benefits: string[];
  specs: Fact[];
};
export type PhotoReport = {
  observations: string[];
  assumptions: string[];
  quality: string[];
  shots: string[];
  brief: string;
  image_prompt: string;
};
export type Photo = {
  id: string;
  url: string;
  report: PhotoReport | null;
  previous_report: boolean;
};
export type Notice = { questions: string[]; remarks: string[] };
export type Usage = { input_tokens: number; output_tokens: number; total_tokens: number; reasoning_tokens: number | null };
export type Message = { id: string; role: "user" | "assistant"; text: string; usage: Usage | null };
export type Version = {
  id: string; kind: string; created_at: string; card: Card;
  notice: Notice; stale: string[]; pending: boolean;
};
export type ProductSummary = { id: string; name: string; demo: boolean };
export type Product = ProductSummary & {
  source: Source;
  card: Card;
  revision: number;
  notice: Notice;
  stale: string[];
  messages: Message[];
  versions: Version[];
  photo: Photo | null;
};
export type Connection = {
  mode: "server" | "own";
  model: string;
  ready: boolean;
  available: string[];
  server_available: boolean;
};

export const emptyCard: Card = { title: "", short: "", full: "", benefits: [], specs: [] };
export const categories: Record<string, string> = {
  "": "Категория не указана", lighting: "Освещение", home: "Дом и хранение", apparel: "Одежда и аксессуары",
};

export const fieldNames: Record<string, string> = {
  title: "Название", short: "Краткое описание", full: "Полное описание",
  benefits: "Преимущества", specs: "Характеристики",
};
