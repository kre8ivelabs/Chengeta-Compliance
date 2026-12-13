/** Standard envelope returned by the CHENGETA Compliance REST API. */
export interface ApiResponse<T> {
  data: T;
  meta?: ApiMeta;
}

export interface ApiMeta {
  page?: number;
  pageSize?: number;
  total?: number;
  generatedAt?: string;
  /** True when the payload comes from the in-browser demonstration service. */
  demonstration?: boolean;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: Record<string, string[]>;
}

export type DataSource = 'mock' | 'api';
