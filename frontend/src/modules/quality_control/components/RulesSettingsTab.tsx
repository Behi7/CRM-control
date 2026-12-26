import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, Edit2, X, Sparkles, Loader2, SlidersHorizontal, Inbox } from 'lucide-react';
import { qcApi, QcRule } from '../api/qcApi';
import { useLanguage } from '../../../i18n/LanguageContext';
import { LiveSaveBadge } from '../../../shared/components/settings';

interface RulesSettingsTabProps {
  accountId: number;
  pipelines: Array<{ id: number; name: string }>;
  pipelineId?: number;
}

export default function RulesSettingsTab({ accountId, pipelines, pipelineId }: RulesSettingsTabProps) {
  const { lang, t } = useLanguage();
  const queryClient = useQueryClient();

  const [selectedPipelineId, setSelectedPipelineId] = useState<number | undefined>(
    pipelineId || pipelines[0]?.id
  );

  useEffect(() => {
    if (pipelineId) {
      setSelectedPipelineId(pipelineId);
    }
  }, [pipelineId]);

  const [isAdding, setIsAdding] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newPenalty, setNewPenalty] = useState(15);

  const [editingRuleId, setEditingRuleId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editPenalty, setEditPenalty] = useState(15);

  const { data: rules, isLoading } = useQuery({
    queryKey: ['qc-rules', accountId, selectedPipelineId],
    queryFn: () => qcApi.listRules(accountId, selectedPipelineId),
  });

  const createMut = useMutation({
    mutationFn: (data: any) => qcApi.createRule(accountId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['qc-rules', accountId] });
      setIsAdding(false);
      setNewTitle('');
      setNewDesc('');
      setNewPenalty(15);
    },
  });

  const updateMut = useMutation({
    mutationFn: ({ id, data }: { id: number; data: any }) => qcApi.updateRule(accountId, id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['qc-rules', accountId] });
      setEditingRuleId(null);
    },
  });

  const deleteMut = useMutation({
    mutationFn: (ruleId: number) => qcApi.deleteRule(accountId, ruleId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['qc-rules', accountId] });
    },
  });

  const seedDefaultMut = useMutation({
    mutationFn: () => qcApi.seedDefaultRules(accountId, selectedPipelineId, lang),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['qc-rules', accountId] });
    },
  });

  const handleStartEdit = (rule: QcRule) => {
    setEditingRuleId(rule.id);
    setEditTitle(rule.title);
    setEditDesc(rule.description || '');
    setEditPenalty(rule.penaltyPoints);
  };

  const handleSaveEdit = (ruleId: number) => {
    if (!editTitle.trim()) return;
    updateMut.mutate({
      id: ruleId,
      data: {
        title: editTitle.trim(),
        description: editDesc.trim() || undefined,
        penaltyPoints: editPenalty,
      },
    });
  };

  const handleCreate = (e?: React.SyntheticEvent) => {
    if (e) e.preventDefault();
    if (!newTitle.trim()) return;
    createMut.mutate({
      pipelineId: selectedPipelineId ?? null,
      title: newTitle.trim(),
      description: newDesc.trim() || undefined,
      penaltyPoints: newPenalty,
      sortOrder: (rules?.length || 0) + 1,
      isActive: true,
    });
  };

  return (
    <div className="space-y-4">
      {/* Pipeline Selector Bar */}
      <div className="ui-card p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mb-2">
            <SlidersHorizontal size={13} className="text-indigo-500" />
            <span>{t('qc_rules_pipeline_label')}</span>
          </span>
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setSelectedPipelineId(undefined)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                selectedPipelineId === undefined
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {t('qc_rules_all_pipelines')}
            </button>
            {pipelines.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedPipelineId(p.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  selectedPipelineId === p.id
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {p.name}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <LiveSaveBadge />
          <button
            type="button"
            disabled={seedDefaultMut.isPending}
            onClick={() => seedDefaultMut.mutate()}
            className="h-9 px-3.5 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:hover:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/70 text-xs font-medium rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            title={t('qc_rules_seed_tooltip')}
          >
            {seedDefaultMut.isPending ? (
              <Loader2 size={14} className="animate-spin text-indigo-600 dark:text-indigo-400" />
            ) : (
              <Sparkles size={14} className="text-indigo-600 dark:text-indigo-400" />
            )}
            <span>{t('qc_rules_seed_btn')}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsAdding(!isAdding)}
            className="h-9 px-3.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium rounded-lg flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer shrink-0"
          >
            <Plus size={15} />
            <span>{t('qc_rules_add_btn')}</span>
          </button>
        </div>
      </div>

      {/* Add New Rule Form */}
      {isAdding && (
        <div className="bg-indigo-50/60 dark:bg-indigo-950/25 border border-indigo-200/80 dark:border-indigo-900/50 p-4 rounded-xl space-y-3 animate-in fade-in">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-xs text-indigo-900 dark:text-indigo-200">
              {t('qc_rules_new_title')}
            </span>
            <button
              type="button"
              onClick={() => setIsAdding(false)}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('qc_rules_name_label')}
              </label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleCreate();
                  }
                }}
                placeholder={t('qc_rules_name_ph')}
                className="ui-control w-full px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('qc_rules_weight_label')}
              </label>
              <input
                type="number"
                min={1}
                max={50}
                value={newPenalty}
                onChange={(e) => setNewPenalty(Number(e.target.value))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleCreate();
                  }
                }}
                className="ui-control w-full px-3 tabular-nums focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
              {t('qc_rules_criteria_label')}
            </label>
            <textarea
              rows={2}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder={t('qc_rules_criteria_ph')}
              className="w-full p-2.5 border border-slate-200 dark:border-slate-700/80 rounded-lg text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none resize-y"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setIsAdding(false)}
              className="h-8 px-3 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              onClick={handleCreate}
              disabled={createMut.isPending}
              className="h-8 px-4 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium rounded-lg shadow-xs cursor-pointer disabled:opacity-50"
            >
              {createMut.isPending ? '...' : t('qc_rules_save_btn')}
            </button>
          </div>
        </div>
      )}

      {/* Rules List */}
      {isLoading ? (
        <div className="py-12 flex items-center justify-center gap-2 text-slate-400">
          <Loader2 size={20} className="animate-spin" />
          <span>{t('qc_rules_loading')}</span>
        </div>
      ) : rules && rules.length > 0 ? (
        <div className="space-y-2.5">
          {rules.map((rule, idx) => {
            const isEditing = editingRuleId === rule.id;

            return (
              <div
                key={rule.id}
                className="ui-card p-4 flex items-center justify-between gap-4 transition-all"
              >
                {isEditing ? (
                  <div className="flex-1 space-y-2.5">
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSaveEdit(rule.id);
                          }
                        }}
                        className="ui-control col-span-2 px-3 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
                      />
                      <input
                        type="number"
                        value={editPenalty}
                        onChange={(e) => setEditPenalty(Number(e.target.value))}
                        className="ui-control px-3 tabular-nums focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none"
                      />
                    </div>
                    <textarea
                      rows={2}
                      value={editDesc}
                      onChange={(e) => setEditDesc(e.target.value)}
                      placeholder={t('qc_rules_criteria_short_ph')}
                      className="w-full p-2.5 border border-slate-200 dark:border-slate-700/80 rounded-lg text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500 outline-none resize-y"
                    />
                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setEditingRuleId(null)}
                        className="h-8 px-3 text-xs font-medium text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      >
                        {t('cancel')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(rule.id)}
                        className="h-8 text-xs px-3.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-medium cursor-pointer"
                      >
                        {t('save')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start gap-3.5">
                      <div className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-semibold text-xs flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                        {idx + 1}
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                            {rule.title}
                          </span>
                          <span className="text-[11px] px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 font-medium border border-slate-200/80 dark:border-slate-700/80 tabular-nums">
                            {t('qc_rules_weight_prefix')} {rule.penaltyPoints} {t('qc_rules_points_short')}
                          </span>
                        </div>
                        {rule.description && (
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 whitespace-pre-wrap">
                            {rule.description}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleStartEdit(rule)}
                        className="p-1.5 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        title={t('edit')}
                      >
                        <Edit2 size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteMut.mutate(rule.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                        title={t('delete')}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="ui-card p-8 text-center text-slate-400 space-y-3">
          <Inbox size={28} className="mx-auto opacity-60" />
          <p className="text-sm">{t('qc_rules_empty')}</p>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              disabled={seedDefaultMut.isPending}
              onClick={() => seedDefaultMut.mutate()}
              className="h-9 px-4 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              {seedDefaultMut.isPending ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
              <span>{t('qc_rules_seed_empty_btn')}</span>
            </button>
            <button
              type="button"
              onClick={() => setIsAdding(true)}
              className="h-9 px-4 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus size={15} />
              <span>{t('qc_rules_add_custom_btn')}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
