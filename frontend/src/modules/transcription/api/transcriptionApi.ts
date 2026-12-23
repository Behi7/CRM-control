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
  dateFrom?: string;
  dateTo?: string;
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
    if (params.dateFrom) query.set('date_from', params.dateFrom);
    if (params.dateTo) query.set('date_to', params.dateTo);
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
};
