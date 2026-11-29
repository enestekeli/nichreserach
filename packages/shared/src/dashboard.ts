export interface DashboardGrowth {
  channelId: string;
  name: string;
  videoId: string;
  title: string;
  deltaViews: number;
  elapsedHours: number;
  viewsPerDay: number;
  measuredAt: number;
}

export interface RadarDashboardData {
  createdAt: string;
  channels: number;
  new7d: number;
  tracking: {
    enabled: boolean;
    enrolled: number;
    measured: number;
    due: number;
    failed: number;
    h24: number;
    d7: number;
  };
  quality: {
    missingSnapshots: number;
    staleSnapshots: number;
    smallSamples: number;
    singleVideoDominance: number;
    repeatedOffFormat: number;
    possibleRepeatPairs: number;
  };
  languages: { language: string; channels: number }[];
  recent: { id: string; name: string; firstCapturedAt: string; medianViews: number | null }[];
  rising24h: DashboardGrowth[];
  rising7d: DashboardGrowth[];
  discovery: {
    measuredRuns: number;
    queries: {
      query: string;
      language: string | null;
      searches: number;
      budgetRequests: number;
      uniqueRetainedChannels: number;
      channelsPer100BudgetRequests: number | null;
    }[];
  };
}
