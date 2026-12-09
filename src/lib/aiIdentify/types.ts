/** Vision identify result from the identify-card edge function (and mocks in tests). */

export type PrintingHint = 'holo' | 'reverse' | 'non-holo' | 'stamp';

export interface VisionIdentifyResult {
  name: string | null;
  nameConfidence: number;
  collectorNumber: number | null;
  collectorNumberConfidence: number;
  setTotal: number | null;
  setTotalConfidence: number;
  setCode: string | null;
  setName: string | null;
  setConfidence: number;
  setSymbolDescription: string | null;
  setSymbolConfidence: number;
  regulationMark: string | null;
  regulationMarkConfidence: number;
  language: string | null;
  languageConfidence: number;
  printing: PrintingHint | null;
  printingConfidence: number;
  collectionIndex: number | null;
  collectionIndexConfidence: number;
  provider?: string;
  model?: string;
  usage?: { day: string; count: number; limit: number };
}

export interface VisionCatalogCard {
  setId: string;
  setName: string;
  official: number;
  total: number;
  cardId: string;
  localId: string;
  name: string;
  image?: string;
  abbreviation?: string;
  isPromoSet?: boolean;
}

export interface VisionCatalogPrinting {
  slotKey: string;
  variantKey: string;
  variantLabel: string;
  image?: string;
  promo?: boolean;
}

export interface ResolvedVisionMatch {
  card: VisionCatalogCard;
  score: number;
  nameScore: number;
  numberMatch: boolean;
  totalMatch: boolean;
  setMatch: boolean;
  nameMatch: boolean;
  printing?: VisionCatalogPrinting;
}

export interface ResolveVisionResult {
  matches: ResolvedVisionMatch[];
  /** False when the model name conflicts with every catalog candidate (or name missing). */
  confidentMatch: boolean;
  reason?: string;
}
