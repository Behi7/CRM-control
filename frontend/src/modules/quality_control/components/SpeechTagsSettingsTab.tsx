import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Edit2,
  Inbox,
  Loader2,
  Plus,
  RefreshCw,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { useLanguage } from '../../../i18n/LanguageContext';
import {
  transcriptionApi,
  type SpeechTag,
  type SpeechTagPayload,
} from '../../transcription/api/transcriptionApi';

interface SpeechTagsSettingsTabProps {
  accountId: number;
}

const COLOR_SWATCHES = [
  '#6366f1',
  '#10b981',
  '#f59e0b',
  '#f43f5e',
  '#3b82f6',
  '#8b5cf6',
  '#14b8a6',
  '#64748b',
];

const CATEGORIES = ['general', 'objection', 'greeting', 'closing', 'risk', 'competitor'] as const;

function parsePhrases(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
}

interface TagFormState {
  name: string;
  color: string;
  category: string;
  speakerRole: 'any' | 'manager' | 'client';
  includeText: string;
  excludeText: string;
  isActive: boolean;
}

const EMPTY_FORM: TagFormState = {
  name: '',
  color: COLOR_SWATCHES[0],
  category: 'general',
  speakerRole: 'any',
  includeText: '',
  excludeText: '',
  isActive: true,
};

function toPayload(form: TagFormState): SpeechTagPayload {
  return {
    name: form.name.trim(),
    color: form.color || COLOR_SWATCHES[0],
    category: form.category.trim() || 'general',
    speakerRole: form.speakerRole,
    includePhrases: parsePhrases(form.includeText),
    excludePhrases: parsePhrases(form.excludeText),
    isActive: form.isActive,
  };
}

export default function SpeechTagsSettingsTab({ accountId }: SpeechTagsSettingsTabProps) {
  const { lang } = useLanguage();
  const isUz = lang === 'uz';
  const qc = useQueryClient();

  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<TagFormState>(EMPTY_FORM);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const tagsQuery = useQuery({
    queryKey: ['speech-tags', accountId],
    queryFn: () => transcriptionApi.listSpeechTags(accountId),
    enabled: !!accountId,
  });

  const invalidateTags = () => {
    qc.invalidateQueries({ queryKey: ['speech-tags', accountId] });
    qc.invalidateQueries({ queryKey: ['transcription-calls', accountId] });
    qc.invalidateQueries({ queryKey: ['qc-calls', accountId] });
    qc.invalidateQueries({ queryKey: ['qc-stats', accountId] });
  };

  const createMut = useMutation({
    mutationFn: (payload: SpeechTagPayload) => transcriptionApi.createSpeechTag(accountId, payload),
    onSuccess: () => {
      invalidateTags();
      setIsAdding(false);
      setForm(EMPTY_FORM);
      setNotice({ type: 'ok', text: isUz ? 'Teg qo‘shildi' : 'Тег добавлен' });
      setTimeout(() => setNotice(null), 3000);
    },
    onError: (err: any) => {
      setNotice({ type: 'err', text: err?.message || (isUz ? 'Xatolik' : 'Ошибка сохранения') });
    },
  });

  const updateMut = useMutation({
    mutationFn: ({ id, payload }: { id: number; payload: Partial<SpeechTagPayload> }) =>
      transcriptionApi.updateSpeechTag(accountId, id, payload),
    onSuccess: () => {
      invalidateTags();
      setEditingId(null);
      setForm(EMPTY_FORM);
    },
    onError: (err: any) => {
      setNotice({ type: 'err', text: err?.message || (isUz ? 'Xatolik' : 'Ошибка обновления') });
    },
  });

  const deleteMut = useMutation({
    mutationFn: (id: number) => transcriptionApi.deleteSpeechTag(accountId, id),
    onSuccess: () => invalidateTags(),
  });

  const retagMut = useMutation({
    mutationFn: () => transcriptionApi.retagTranscripts(accountId),
    onSuccess: (res) => {
      invalidateTags();
      qc.invalidateQueries({ queryKey: ['qc-calls', accountId] });
      setNotice({
        type: 'ok',
        text: isUz
          ? `Qayta belgilandi: ${res.tagged} / ${res.processed}`
          : `Переразмечено звонков: ${res.tagged} из ${res.processed}`,
      });
      setTimeout(() => setNotice(null), 5000);
    },
    onError: (err: any) => {
      setNotice({
        type: 'err',
        text: err?.message || (isUz ? 'Qayta belgilashda xatolik' : 'Ошибка переразметки'),
      });
    },
  });

  const roleLabel = (role: string) => {
    if (role === 'manager') return isUz ? 'Menejer' : 'Менеджер';
    if (role === 'client') return isUz ? 'Mijoz' : 'Клиент';
    return isUz ? 'Istalgan' : 'Любой';
  };

  const categoryLabel = (cat: string) => {
    const map: Record<string, [string, string]> = {
      general: ['Общая', 'Umumiy'],
      objection: ['Возражение', "E'tiroz"],
      greeting: ['Приветствие', 'Salomlashish'],
      closing: ['Закрытие', 'Yakunlash'],
      risk: ['Риск', 'Xavf'],
      competitor: ['Конкурент', 'Raqobatchi'],
    };
    const pair = map[cat];
    if (!pair) return cat;
    return isUz ? pair[1] : pair[0];
  };

  const startAdd = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setIsAdding(true);
  };

  const startEdit = (tag: SpeechTag) => {
    setIsAdding(false);
    setEditingId(tag.id);
    setForm({
      name: tag.name,
      color: tag.color || COLOR_SWATCHES[0],
      category: tag.category || 'general',
      speakerRole: tag.speakerRole || 'any',
      includeText: (tag.includePhrases || []).join('\n'),
      excludeText: (tag.excludePhrases || []).join('\n'),
      isActive: tag.isActive,
    });
  };

  const handleSave = (e?: React.SyntheticEvent) => {
    if (e) e.preventDefault();
    if (!form.name.trim()) return;
    const payload = toPayload(form);
    if (payload.includePhrases.length === 0) {
      setNotice({
        type: 'err',
        text: isUz ? 'Kamida bitta kalit iborani kiriting' : 'Добавьте хотя бы одну фразу включения',
      });
      return;
    }
    if (editingId !== null) {
      updateMut.mutate({ id: editingId, payload });
    } else {
      createMut.mutate(payload);
    }
  };

  const renderFormFields = (isSaving: boolean, onCancel: () => void) => (
    <div className="space-y-3">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
            {isUz ? 'Teg nomi' : 'Название тега'}
          </label>
          <input
            type="text"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder={isUz ? 'Masalan: Qimmat' : 'Например: Дорого'}
            className="ui-control w-full px-3 text-xs focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
            {isUz ? 'Kategoriya' : 'Категория'}
          </label>
          <select
            value={form.category}
            onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
            className="ui-control w-full px-3 text-xs focus:ring-2 focus:ring-indigo-500/40 outline-none cursor-pointer"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {categoryLabel(c)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
            {isUz ? 'Spiker roli' : 'Роль спикера'}
          </label>
          <select
            value={form.speakerRole}
            onChange={(e) =>
              setForm((f) => ({
                ...f,
                speakerRole: e.target.value as 'any' | 'manager' | 'client',
              }))
            }
            className="ui-control w-full px-3 text-xs focus:ring-2 focus:ring-indigo-500/40 outline-none cursor-pointer"
          >
            <option value="any">{roleLabel('any')}</option>
            <option value="manager">{roleLabel('manager')}</option>
            <option value="client">{roleLabel('client')}</option>
          </select>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400 mr-1">
            {isUz ? 'Rang:' : 'Цвет:'}
          </span>
          {COLOR_SWATCHES.map((hex) => (
            <button
              key={hex}
              type="button"
              onClick={() => setForm((f) => ({ ...f, color: hex }))}
              className={`w-6 h-6 rounded-full cursor-pointer transition-transform ${
                form.color === hex ? 'ring-2 ring-offset-2 ring-indigo-500 scale-110' : 'opacity-80 hover:opacity-100'
              }`}
              style={{ backgroundColor: hex }}
              aria-label={hex}
            />
          ))}
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={form.isActive}
            onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
            className="rounded accent-indigo-600"
          />
          <span>{isUz ? 'Faol' : 'Активен'}</span>
        </label>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
            {isUz
              ? "Kalit iboralar (har bir qatorda yoki vergul bilan)"
              : 'Фразы включения (по строкам или через запятую)'}
          </label>
          <textarea
            rows={3}
            value={form.includeText}
            onChange={(e) => setForm((f) => ({ ...f, includeText: e.target.value }))}
            placeholder={isUz ? 'qimmat\nnarxi baland' : 'дорого\nслишком высокая цена'}
            className="w-full p-2.5 border border-slate-200 dark:border-slate-700/80 rounded-lg text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500/40 outline-none resize-y"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
            {isUz
              ? "Istisno iboralar (ixtiyoriy)"
              : 'Фразы исключения (необязательно)'}
          </label>
          <textarea
            rows={3}
            value={form.excludeText}
            onChange={(e) => setForm((f) => ({ ...f, excludeText: e.target.value }))}
            placeholder={isUz ? 'qimmat emas' : 'не дорого'}
            className="w-full p-2.5 border border-slate-200 dark:border-slate-700/80 rounded-lg text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500/40 outline-none resize-y"
          />
        </div>
      </div>

      <div className="flex justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="h-8 px-3 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
        >
          {isUz ? 'Bekor qilish' : 'Отмена'}
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={isSaving}
          className="h-8 px-4 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium rounded-lg shadow-xs cursor-pointer disabled:opacity-50"
        >
          {isSaving ? '...' : isUz ? 'Saqlash' : 'Сохранить'}
        </button>
      </div>
    </div>
  );

  const tags = tagsQuery.data || [];

  return (
    <div className="space-y-4">
      <div className="ui-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
            <Tag size={14} className="text-indigo-500" />
            <span>{isUz ? "Nutq lug'atlari va teglari" : 'Словари и теги речи'}</span>
          </h4>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {isUz
              ? "Transkriptlarda kalit iboralarni avtomatik belgilash uchun lug'atlar."
              : 'Автоматическая разметка звонков по ключевым фразам в транскриптах.'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={retagMut.isPending}
            onClick={() => retagMut.mutate()}
            className="h-9 px-3.5 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:hover:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/70 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
          >
            {retagMut.isPending ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <RefreshCw size={14} />
            )}
            <span>{isUz ? "Qo'ng'iroqlarni qayta belgilash" : 'Переразметить звонки'}</span>
          </button>

          <button
            type="button"
            onClick={startAdd}
            className="h-9 px-3.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <Plus size={15} />
            <span>{isUz ? 'Teg qo‘shish' : 'Добавить тег'}</span>
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`px-3.5 py-2.5 rounded-lg text-xs font-medium flex items-center gap-2 border ${
            notice.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/60'
              : 'bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 border-rose-200/80 dark:border-rose-800/60'
          }`}
        >
          {notice.type === 'ok' ? <CheckCircle2 size={14} /> : <X size={14} />}
          <span>{notice.text}</span>
        </div>
      )}

      {isAdding && (
        <div className="bg-indigo-50/60 dark:bg-indigo-950/25 border border-indigo-200/80 dark:border-indigo-900/50 p-4 rounded-xl space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-xs text-indigo-900 dark:text-indigo-200">
              {isUz ? 'Yangi teg' : 'Новый тег словаря'}
            </span>
            <button
              type="button"
              onClick={() => setIsAdding(false)}
              className="text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
          {renderFormFields(createMut.isPending, () => setIsAdding(false))}
        </div>
      )}

      {tagsQuery.isLoading ? (
        <div className="py-12 flex items-center justify-center gap-2 text-slate-400 text-xs">
          <Loader2 size={18} className="animate-spin text-indigo-600" />
          <span>{isUz ? 'Yuklanmoqda...' : 'Загрузка словарей...'}</span>
        </div>
      ) : tags.length > 0 ? (
        <div className="space-y-2.5">
          {tags.map((tag) => {
            const isEditing = editingId === tag.id;
            return (
              <div key={tag.id} className="ui-card p-4 transition-all">
                {isEditing ? (
                  renderFormFields(updateMut.isPending, () => setEditingId(null))
                ) : (
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: tag.color || COLOR_SWATCHES[0] }}
                        />
                        <span
                          className={`text-sm font-semibold ${
                            tag.isActive
                              ? 'text-slate-900 dark:text-slate-100'
                              : 'text-slate-400 line-through'
                          }`}
                        >
                          {tag.name}
                        </span>
                        <span className="text-[11px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium">
                          {categoryLabel(tag.category)}
                        </span>
                        <span className="text-[11px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium">
                          {roleLabel(tag.speakerRole)}
                        </span>
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-medium tabular-nums border border-indigo-200/70 dark:border-indigo-800/60">
                          {tag.hitCallsCount} {isUz ? "qo'ng'iroq" : 'зв.'}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {(tag.includePhrases || []).map((p) => (
                          <span
                            key={`inc-${p}`}
                            className="text-[11px] px-2 py-0.5 rounded bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/50"
                          >
                            +{p}
                          </span>
                        ))}
                        {(tag.excludePhrases || []).map((p) => (
                          <span
                            key={`exc-${p}`}
                            className="text-[11px] px-2 py-0.5 rounded bg-rose-50/80 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 border border-rose-200/60 dark:border-rose-800/50"
                          >
                            −{p}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEdit(tag)}
                        className="p-1.5 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        title={isUz ? 'Tahrirlash' : 'Редактировать'}
                      >
                        <Edit2 size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteMut.mutate(tag.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                        title={isUz ? "O'chirish" : 'Удалить'}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="ui-card p-8 text-center text-slate-400 space-y-2">
          <Inbox size={28} className="mx-auto opacity-60" />
          <p className="text-sm">
            {isUz ? "Hozircha lug'at teglari yo'q" : 'Теги словаря пока не добавлены'}
          </p>
        </div>
      )}
    </div>
  );
}
