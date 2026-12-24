import { baseApi } from '../../../shared/api/base-client';

export type TranscriptStatus = 'pending' | 'processing' | 'completed' | 'failed' | 'skipped';

export interface TranscriptWord {
  word: string;
  startSec: number;
  endSec: number;
}

export interface TranscriptSegment {
  role: 'ivr' | 'manager' | 'client' | string;
  speakerRaw?: string | null;
  startSec: number;
  endSec: number;
  text: string;
  words?: TranscriptWord[];
}

export interface SpeechMetrics {
  durationSec?: number | null;
  ivrSec?: number | null;
  talkRatioManager?: number | null;
  talkRatioClient?: number | null;
  silenceRatio?: number | null;
  pauseCount?: number | null;
  avgPauseSec?: number | null;
  maxPauseSec?: number | null;
  overlapCount?: number | null;
  overlapSec?: number | null;
  wpsManager?: number | null;
  wpsClient?: number | null;
  diarizationSkipped?: boolean | null;
}

export interface AggregatedSpeechMetrics {
  sampleCount: number;
  avgTalkRatioManager: number | null;
  avgTalkRatioClient: number | null;
  avgSilenceRatio: number | null;
  avgPauseCount: number | null;
  avgMaxPauseSec: number | null;
  avgOverlapCount: number | null;
  avgWpsManager: number | null;
}

export interface MatchedSpeechTag {
  tagId: number;
  name: string;
  color: string;
  category: string;
  hitCount: number;
  matchedPhrases: string[];
  firstHitSec: number | null;
}

export interface SpeechTag {
  id: number;
  accountId: number;
  name: string;
  color: string;
  category: string;
  speakerRole: 'any' | 'manager' | 'client';
  includePhrases: string[];
  excludePhrases: string[];
  isActive: boolean;
  hitCallsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SpeechTagPayload {
  name: string;
  color: string;
  category: string;
  speakerRole: 'any' | 'manager' | 'client';
  includePhrases: string[];
  excludePhrases: string[];
  isActive: boolean;
}

export interface TranscriptListItem {
  id: number;
  accountId: number;
  callId?: number | null;
  externalCallId?: string | null;
  status: TranscriptStatus | string;
  skipReason?: string | null;
  providerModel?: string | null;
  detectedLanguage?: string | null;
  callDirection?: 'in' | 'out' | string | null;
  callDate?: string | null;
  durationSeconds?: number | null;
  phone?: string | null;
  leadId?: number | null;
  leadName?: string | null;
  managerName?: string | null;
  amoUserId?: number | null;
  segmentCount?: number | null;
  previewText?: string | null;
  speechMetrics?: SpeechMetrics | null;
  matchedTags?: MatchedSpeechTag[] | null;
  errorMessage?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TranscriptDetail extends TranscriptListItem {
  recordingUrl?: string | null;
  rawText?: string | null;
  segments?: TranscriptSegment[] | null;
  speakerMap?: Record<string, string> | null;
  languageCodes?: string[] | null;
  mode?: 'VERBATIM' | 'SMART' | string | null;
  audioDurationSec?: number | null;
  audioMime?: string | null;
  attempts?: number | null;
}

export interface TranscriptListResponse {
  items: TranscriptListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ListTranscriptsParams {
  status?: string;
  search?: string;
  amoUserId?: number;
  managerIds?: number[];
  pipelineIds?: number[];
  dateFrom?: string;
  dateTo?: string;
  direction?: string;
  detectedLanguage?: string;
  tagId?: number;
  page?: number;
  pageSize?: number;
}

export const transcriptionApi = {
  listTranscripts: (accountId: number, params: ListTranscriptsParams = {}) => {
    const query = new URLSearchParams();
    query.set('account_id', String(accountId));
    if (params.status && params.status !== 'all') query.set('status', params.status);
    if (params.search && params.search.trim()) query.set('search', params.search.trim());
    if (params.amoUserId !== undefined) query.set('amo_user_id', String(params.amoUserId));
    if (params.managerIds && params.managerIds.length > 0) {
      query.set('manager_ids', params.managerIds.join(','));
    }
    if (params.pipelineIds && params.pipelineIds.length > 0) {
      query.set('pipeline_ids', params.pipelineIds.join(','));
    }
    if (params.dateFrom) query.set('date_from', params.dateFrom);
    if (params.dateTo) query.set('date_to', params.dateTo);
    if (params.direction && params.direction !== 'all') query.set('direction', params.direction);
    if (params.detectedLanguage && params.detectedLanguage !== 'all') {
      query.set('detected_language', params.detectedLanguage);
    }
    if (params.tagId !== undefined) query.set('tag_id', String(params.tagId));
    query.set('page', String(params.page || 1));
    query.set('page_size', String(params.pageSize || 30));
    return baseApi<TranscriptListResponse>(`/transcription/calls?${query.toString()}`);
  },

  getTranscriptDetail: (accountId: number, transcriptId: number) =>
    baseApi<TranscriptDetail>(`/transcription/calls/${transcriptId}?account_id=${accountId}`),

  retranscribeTranscript: (
    accountId: number,
    transcriptId: number,
    model?: 'gemini-3.8-flash' | 'gemini-transcribe-1'
  ) =>
    baseApi<TranscriptDetail>(
      `/transcription/calls/${transcriptId}/retranscribe?account_id=${accountId}`,
      {
        method: 'POST',
        body: JSON.stringify(model ? { model } : {}),
      }
    ),

  reassignTranscriptRoles: (
    accountId: number,
    transcriptId: number,
    managerSpeaker: string
  ) =>
    baseApi<TranscriptDetail>(
      `/transcription/calls/${transcriptId}/reassign-roles?account_id=${accountId}`,
      {
        method: 'POST',
        body: JSON.stringify({ managerSpeaker }),
      }
    ),

  listSpeechTags: (accountId: number) =>
    baseApi<SpeechTag[]>(`/transcription/tags?account_id=${accountId}`),

  createSpeechTag: (accountId: number, payload: SpeechTagPayload) =>
    baseApi<SpeechTag>(`/transcription/tags?account_id=${accountId}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateSpeechTag: (accountId: number, tagId: number, payload: Partial<SpeechTagPayload>) =>
    baseApi<SpeechTag>(`/transcription/tags/${tagId}?account_id=${accountId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteSpeechTag: (accountId: number, tagId: number) =>
    baseApi<{ ok: boolean }>(`/transcription/tags/${tagId}?account_id=${accountId}`, {
      method: 'DELETE',
    }),

  retagTranscripts: (accountId: number) =>
    baseApi<{ processed: number; tagged: number }>(
      `/transcription/tags/retag?account_id=${accountId}`,
      {
        method: 'POST',
      }
    ),
};
