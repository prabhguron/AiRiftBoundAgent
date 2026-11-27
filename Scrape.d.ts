// Types for the prototype scraper in Scrape.js, used by the /api/events route in backend/server.ts.
export interface ScrapedEvent {
  Month: string;
  Day: number;
  WeekTime: string;
  Title: string;
  Type: string;
  Price: number;
  Players: number | null;
  Capacity: number | null;
  IsFull: boolean;
  Store: string;
  Distance: string;
  Location: string;
  EventURL: string;
}
export declare function Scrape(): Promise<ScrapedEvent[]>;
