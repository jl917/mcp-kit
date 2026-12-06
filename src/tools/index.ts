import { tools as exchangeTools } from './exchange';
import { tools as movieTools } from './movie';
import { tools as slackTools } from './slack';
import { tools as slackDigestTools } from './slack-digest';
import { tools as slackInsightTools } from './slack-insight';
import { tools as slackReadTools } from './slack-read';
import { tools as systemTools } from './system';

export { exchangeRatesTool, exchangeRateTool } from './exchange';
export { nowPlayingMoviesTool, upcomingMoviesTool, movieRecommendationsTool } from './movie';
export {
  systemBatteryTool,
  systemMemoryTool,
  systemCpuTool,
  systemDiskTool,
  systemInfoTool,
} from './system';
export { slackSendMessageTool, slackReplyThreadTool, slackAddReactionTool } from './slack';
export {
  slackListChannelsTool,
  slackGetChannelHistoryTool,
  slackGetThreadTool,
  slackSearchMessagesTool,
  slackGetUserInfoTool,
} from './slack-read';
export {
  slackSummarizeChannelTool,
  slackSummarizeThreadTool,
  slackDailyReportTool,
} from './slack-digest';
export {
  slackExtractActionItemsTool,
  slackFindDecisionsTool,
  slackFindUnansweredTool,
  slackProjectStatusTool,
} from './slack-insight';

/**
 * MCP 클라이언트 설정에 실어 줘야 하는 환경 변수.
 *
 * README의 `env` 블록이 이 목록과 같아야 합니다. README는 손으로 쓰므로 여기를
 * 늘리면 README도 함께 고칩니다. TMDB는 읽기 액세스 토큰(`TMDB_ACCESS_TOKEN`)도
 * 받지만, 복사해 쓰는 설정에는 둘 중 하나만 있으면 되므로 v3 API 키만 싣습니다.
 *
 * Slack은 봇 토큰을 싣습니다. `slack_search_messages`만 사용자 토큰
 * (`SLACK_USER_TOKEN`)을 따로 요구하므로, 검색을 쓸 때 추가합니다.
 */
export const UTILS_ENV_KEYS = ['TMDB_API_KEY', 'SLACK_BOT_TOKEN'] as const;

export const tools = {
  ...exchangeTools,
  ...movieTools,
  ...systemTools,
  ...slackTools,
  ...slackReadTools,
  ...slackDigestTools,
  ...slackInsightTools,
};
