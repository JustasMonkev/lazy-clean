export interface Minimum {
  sku: string;
  keep: number;
  orderSize: number;
}

export const MINIMUMS: Minimum[] = [
  { sku: 'TAPE-50', keep: 40, orderSize: 120 },
  { sku: 'BOX-S', keep: 200, orderSize: 500 },
  { sku: 'BOX-L', keep: 80, orderSize: 250 },
  { sku: 'LABEL-A6', keep: 1000, orderSize: 5000 },
];
