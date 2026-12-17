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

export interface DashboardMomentum {
  channelId: string;
  name: string;
  videoId: string;
  title: string;
  previousViewsPerDay: number;
  recentViewsPerDay: number;
  changeViewsPerDay: number;
  ratio: number | null;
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
  researchFit: Record<string, number>;
  niches: {
    qualifiedChannels: number;
    classifiedChannels: number;
    topicGroups: {
      topic: string;
      channels: number;
      channelIds: string[];
      languages: {
        language: string;
        channels: number;
        strong: number;
        measuredH24: number;
        measuredD7: number;
        medianViews: number | null;
      }[];
      otherOrUnknown: number;
      exploreLanguages: string[];
    }[];
    microNiches: { language: string; phrase: string; channelIds: string[] }[];
    similarChannelCount: number;
  };
  languages: { language: string; channels: number }[];
  recent: { id: string; name: string; firstCapturedAt: string; medianViews: number | null }[];
  rising24h: DashboardGrowth[];
  rising7d: DashboardGrowth[];
  momentum?: {
    measuredChannels: number;
    breakoutChannels: number;
    breakouts: DashboardMomentum[];
  };
  discovery: {
    measuredRuns: number;
    queries: {
      query: string;
      language: string | null;
      searches: number;
      budgetRequests: number;
      uniqueRetainedChannels: number;
      strongChannels: number;
      promisingChannels: number;
      qualityPer100BudgetRequests: number | null;
      channelsPer100BudgetRequests: number | null;
    }[];
  };
}
