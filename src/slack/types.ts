/** Slack Web API 기본 주소. 모든 메서드가 이 주소 아래 `conversations.history` 같은 이름으로 붙습니다. */
export const SLACK_BASE_URL = 'https://slack.com/api';

/** 요청 하나에 허용할 시간. */
export const DEFAULT_TIMEOUT_MS = 10_000;

/** 자격 증명을 읽는 환경 변수. */
export const SLACK_ENV_KEYS = ['SLACK_BOT_TOKEN', 'SLACK_USER_TOKEN'] as const;

/**
 * 토큰 종류.
 *
 * 봇 토큰(`xoxb-`)은 앱으로서 움직이고, 사용자 토큰(`xoxp-`)은 설치한 사람으로서
 * 움직입니다. 대부분의 메서드는 봇 토큰을 받지만 `search.messages`처럼 사용자
 * 토큰만 받는 메서드가 있어 둘을 구분해 둡니다.
 */
export const TOKEN_KINDS = ['bot', 'user'] as const;

export type TokenKind = (typeof TOKEN_KINDS)[number];

/**
 * Slack 자격 증명.
 *
 * 둘 다 선택입니다. 하나도 없으면 `requireToken()`이 환경 변수 이름을 담아
 * 실패합니다.
 */
export interface SlackAuth {
  botToken?: string;
  userToken?: string;
}

/** 쿼리 문자열로 실어 보낼 값. `undefined`와 빈 문자열은 빠집니다. */
export type QueryParams = Record<string, string | number | boolean | undefined>;

/** `POST` 본문으로 보낼 값. `undefined`는 빠집니다. */
export type JsonBody = Record<string, unknown>;

/**
 * Slack이 모든 응답에 공통으로 싣는 봉투.
 *
 * Slack은 실패도 HTTP 200으로 돌려주고 `ok: false`와 `error` 코드로만 알립니다.
 * 그래서 상태 코드만 보면 실패를 놓칩니다 — `slackCall()`이 이 봉투를 열어 봅니다.
 */
export interface SlackEnvelope {
  ok: boolean;
  /** `ok: false`일 때 들어오는 기계가 읽는 오류 코드 (예: `channel_not_found`). */
  error?: string;
  /** 성공했지만 알릴 것이 있을 때 들어옵니다 (예: `missing_charset`). */
  warning?: string;
  response_metadata?: {
    /** 커서 페이지네이션의 다음 커서. 마지막 쪽에서는 빈 문자열입니다. */
    next_cursor?: string;
    messages?: string[];
  };
}

/** 한 번에 가져올 메시지 수 기본값. */
export const DEFAULT_MESSAGE_LIMIT = 100;

/**
 * 한 번에 가져올 메시지 수 상한.
 *
 * Slack이 `conversations.history`에 허용하는 상한과 같습니다. 스키마에 `maximum`을
 * 쓸 수 없으므로 도메인 계층에서 잘라 냅니다.
 */
export const MAX_MESSAGE_LIMIT = 1000;

/** 채널 목록을 한 번에 가져올 개수 상한. */
export const MAX_CHANNEL_LIMIT = 1000;

/** 검색 결과를 한 번에 가져올 개수 기본값과 상한. */
export const DEFAULT_SEARCH_COUNT = 20;
export const MAX_SEARCH_COUNT = 100;

/** 기간을 지정하지 않았을 때 되돌아볼 시간. */
export const DEFAULT_WINDOW_HOURS = 24;

/** 조회할 대화 종류 기본값. 봇이 들어가 있는 공개·비공개 채널입니다. */
export const DEFAULT_CHANNEL_TYPES = 'public_channel,private_channel';

/** 대화 종류로 고를 수 있는 값. */
export const CONVERSATION_TYPES = ['public_channel', 'private_channel', 'mpim', 'im'] as const;

/** 검색 정렬 기준. */
export const SEARCH_SORTS = ['score', 'timestamp'] as const;

export type SearchSort = (typeof SEARCH_SORTS)[number];

/** Slack이 내려주는 메시지 객체 중 이 도구가 읽는 필드. */
export interface SlackRawMessage {
  type?: string;
  subtype?: string;
  user?: string;
  bot_id?: string;
  username?: string;
  text?: string;
  ts: string;
  thread_ts?: string;
  reply_count?: number;
  reply_users_count?: number;
  latest_reply?: string;
  permalink?: string;
  reactions?: { name?: string; count?: number; users?: string[] }[];
  files?: { name?: string; filetype?: string }[];
  /** `search.messages`의 결과에만 담깁니다. */
  channel?: { id?: string; name?: string };
}

/** Slack이 내려주는 대화 객체 중 이 도구가 읽는 필드. */
export interface SlackRawChannel {
  id: string;
  name?: string;
  is_private?: boolean;
  is_archived?: boolean;
  is_member?: boolean;
  is_im?: boolean;
  num_members?: number;
  topic?: { value?: string };
  purpose?: { value?: string };
}

/** Slack이 내려주는 사용자 객체 중 이 도구가 읽는 필드. */
export interface SlackRawUser {
  id: string;
  name?: string;
  real_name?: string;
  deleted?: boolean;
  is_bot?: boolean;
  is_admin?: boolean;
  tz?: string;
  profile?: {
    display_name?: string;
    real_name?: string;
    title?: string;
    status_text?: string;
    image_72?: string;
  };
}

/** 도구가 돌려주는 메시지 한 건. */
export interface MessageRecord {
  /** Slack의 메시지 식별자. 스레드를 가리킬 때 그대로 씁니다. */
  ts: string;
  /** `ts`를 ISO 8601로 바꾼 값. */
  time: string;
  /** 보낸 사람의 id. 봇이 보냈고 id가 없으면 `null` */
  user: string | null;
  /** 보낸 사람의 표시 이름. 찾지 못하면 id를 그대로 씁니다. */
  userName: string;
  /** `<@U123>` 멘션을 `@이름`으로 바꾼 본문. */
  text: string;
  /** 스레드 부모의 `ts`. 스레드에 속하지 않으면 `null` */
  threadTs: string | null;
  /** 스레드 답글 수. 부모 메시지에만 담깁니다. */
  replyCount: number;
  /** 리액션 이름과 개수. */
  reactions: { name: string; count: number }[];
  /** 첨부 파일 이름. */
  files: string[];
  /** 메시지 고유 주소. 모아 오는 경로에서는 `null` */
  permalink: string | null;
  /** 채널 참여·이름 변경 같은 시스템 메시지의 종류. 일반 메시지는 `null` */
  subtype: string | null;
}

/** 도구가 돌려주는 대화 하나. */
export interface ChannelSummary {
  id: string;
  name: string;
  isPrivate: boolean;
  isArchived: boolean;
  /** 토큰의 주체가 이 채널에 들어가 있는지. */
  isMember: boolean;
  memberCount: number | null;
  topic: string;
  purpose: string;
}

/** 도구가 돌려주는 사용자 한 명. */
export interface UserSummary {
  id: string;
  /** 표시 이름 → 실명 → 계정명 순으로 고른 값. */
  name: string;
  realName: string;
  title: string;
  statusText: string;
  isBot: boolean;
  isDeleted: boolean;
  timezone: string | null;
}

/** 조회 기간. Slack에 보낼 때는 epoch 초 문자열로 바뀝니다. */
export interface TimeWindow {
  /** epoch 초 문자열. 시작을 열어 두면 `undefined` */
  oldest?: string;
  /** epoch 초 문자열. 끝을 열어 두면 `undefined` */
  latest?: string;
  /** 사람이 읽는 시작 시각. 열어 두면 `null` */
  since: string | null;
  /** 사람이 읽는 끝 시각. 열어 두면 `null` */
  until: string | null;
}
