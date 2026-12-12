export interface ExtractedMetadata {
  rawHeader: string;
  normalizedHeader: string;
  statementType: string;
  confidence: number;
  extractionMethod: 'regex' | 'heuristic' | 'ml' | 'hybrid';

  // Enhanced header information
  headerInfo?: {
    title?: string;
    subtitle?: string;
    documentType?: string;
    language?: string;
    locale?: string;
  };

  // Statement identification
  statementId?: string;
  sequenceNumber?: number;

  // Additional extracted fields
  customFields?: Record<string, unknown>;
}
