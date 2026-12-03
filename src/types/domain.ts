export type BrokerName = "Flattrade" | "Shoonya";

export type BrokerRecord = Record<string, any>;

export interface BrokerAccount extends BrokerRecord {
  brokerName: string;
  clientId?: string;
  apiKey?: string;
  apiSecret?: string;
  apiToken?: string;
}

export interface SymbolStrike extends BrokerRecord {
  tradingSymbol?: string;
  securityId?: string;
  expiryDate?: string;
  strikePrice?: string | number;
  lotSize?: number | null;
}

export interface BrokerOrder extends BrokerRecord {
  norenordno?: string;
  trantype?: string;
  tsym?: string;
  qty?: string | number;
  prc?: string | number;
  norentm?: string;
  status?: string;
  rejreason?: string;
  flprc?: string | number;
  stat?: string;
}

export interface BrokerTrade extends BrokerOrder {
  norenordno: string;
  trantype: "B" | "S";
  tsym: string;
  exch: string;
  prd: string;
  flid: string;
  flqty: string | number;
  flprc: string | number;
  fltm: string;
}

export interface BrokerPosition extends BrokerRecord {
  tsym: string;
  netqty?: string | number;
  netQty?: string | number;
  exch?: string;
  prd?: string;
  ls?: string | number;
  totbuyavgprc?: string | number;
  totsellavgprc?: string | number;
  rpnl?: string | number;
  lp?: string | number;
  calculatedUrmtom?: number;
  daybuyqty?: string | number;
  daysellqty?: string | number;
  cfbuyqty?: string | number;
  cfsellqty?: string | number;
}

export interface RiskRule extends BrokerRecord {
  tsym?: string;
  status?: string;
  mode?: string;
  slPrice?: number | null;
  targetPrice?: number | null;
  monitor?: string;
  side?: string;
  entry?: number;
  slDelta?: number;
  targetDelta?: number;
  slPoints?: number | null;
  trailPoints?: number | null;
  rev?: number;
  updatedAt?: number;
}

export interface ReconciliationRecord extends BrokerRecord {
  tsym?: string;
  status?: string;
  message?: string;
  recoveryStatus?: string;
}

export interface ReconciliationStatus extends BrokerRecord {
  currentStatus?: string;
  lastSuccessfulAt?: number | null;
  positions?: Record<string, string>;
}

export interface BrokerStreamHealth {
  authenticated: boolean;
  connectionState: string;
  localListener: boolean;
  lastTickAt: number | null;
  lastError: string | null;
  retryAttempt: number;
  updatedAt: number | null;
}

export type TradingSymbol =
  | "NIFTY"
  | "BANKNIFTY"
  | "FINNIFTY"
  | "MIDCPNIFTY"
  | "SENSEX"
  | "BANKEX";

export interface SymbolMarketData {
  expiryDates: string[];
  callStrikes: SymbolStrike[];
  putStrikes: SymbolStrike[];
}

export interface SystemNotice {
  id: string;
  message: string;
  createdAt: number;
  [key: string]: any;
}
