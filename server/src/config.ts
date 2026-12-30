export interface AppConfig {
  port: number;
  databaseUrl: string;
  partnerApiKey: string;
  sessionSecret: string;
  gatewayMode: string;
  gatewayFastMinMs: number;
  gatewayFastMaxMs: number;
  gatewaySlowMinMs: number;
  gatewaySlowMaxMs: number;
}

export function loadConfig(): AppConfig {
  return {
    port: Number(process.env.PORT || 3000),
    databaseUrl:
      process.env.DATABASE_URL ||
      'postgres://catraca:catraca@127.0.0.1:5432/catraca',
    partnerApiKey:
      process.env.PARTNER_API_KEY || 'catraca-partner-key-dev-2026',
    sessionSecret:
      process.env.SESSION_SECRET || 'catraca-session-secret-dev-2026',
    gatewayMode: process.env.GATEWAY_MODE || 'simulated',
    gatewayFastMinMs: Number(process.env.GATEWAY_FAST_MIN_MS ?? 2200),
    gatewayFastMaxMs: Number(process.env.GATEWAY_FAST_MAX_MS ?? 3500),
    gatewaySlowMinMs: Number(process.env.GATEWAY_SLOW_MIN_MS ?? 31000),
    gatewaySlowMaxMs: Number(process.env.GATEWAY_SLOW_MAX_MS ?? 37000)
  };
}
