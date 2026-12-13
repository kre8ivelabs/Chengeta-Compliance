export type SearchGroup =
  | 'Vehicles'
  | 'Drivers'
  | 'Documents'
  | 'Insurance policies'
  | 'Permits'
  | 'Compliance records'
  | 'Transactions';

export interface SearchResult {
  id: string;
  group: SearchGroup;
  title: string;
  subtitle: string;
  path: string;
}
