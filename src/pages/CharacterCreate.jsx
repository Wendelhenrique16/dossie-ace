// src/pages/CharacterCreate.jsx
import { useState, useMemo, useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { LIFE_STAGES } from '../data/lifeStages';
import { BACKGROUND_PACKAGES } from '../data/backgrounds';
import { SKILLS, ATTRIBUTES, groupSkillsByCategory, SKILL_LEVEL_TO_DICE } from '../data/skills';
import { listSelectableOccupations, calculateOccupationBonuses } from '../logic/occupationBonuses';
import { CLASSES, getArchetypesForClass } from '../data/classes';
import { CAMINHOS } from '../data/caminhos';
import { calculateClassBonuses } from '../logic/classBonuses';
import BureaucraticLoader from '../components/BureaucraticLoader';
import { saveCharacterToSupabase, loadCharacter, verifySavedCharacter } from '../logic/saveCharacter';
import { calculatePendingConsequences, CONSEQUENCE_TYPE_LABELS } from '../logic/backgroundConsequences';
import { rollRandomNegativeAspects, getManualNegativeAspectPool } from '../logic/aspectsSelection';
import { rollRandomTraumas, getManualTraumaPool } from '../logic/traumaSelection';
import { TRAUMAS } from '../data/traumas';
import { generateCharacterSheetText, downloadCharacterSheetText } from '../logic/exportCharacterText';
import { downloadCharacterSheetPdf } from '../logic/exportCharacterPdf';
import BackgroundModal from '../components/modals/BackgroundModal';
import AspectsStep from '../components/character/AspectsStep';
import { POSITIVE_ASPECTS, NEGATIVE_ASPECTS } from '../data/aspects';
import { normalizeCharacter } from '../logic/characterNormalizer';
import AbilityCatalogModal from '../components/modals/AbilityCatalogModal';
import { COST_FORMS_BY_WEIGHT, EFFECT_DEFINITIONS, getEffectWeight } from '../data/abilities';
import { ARCHETYPE_BONUSES } from '../data/archetypeBonuses';
import { getSignatureAbilitiesForArchetype } from '../data/abilities';
import { PASSIVE_CATEGORIES } from '../data/fightingStyles';
import {
  FIGHTING_STYLE_AXES, DICE_BONUS_AXES, POSTURE_EFFECTS, PASSIVE_POINTS_PER_UNLOCK,
  MAX_SINGLE_PASSIVE_WEIGHT, EXCLUDED_PASSIVE_EFFECTS, ARTISTA_MARCIAL_ARCHETYPE_ID,
} from '../data/fightingStyles';
import AbilityFields from '../components/character/AbilityFields';

import InventoryStep from '../components/character/InventoryStep';
import MasterGrantsStep from '../components/character/MasterGrantsStep';
import StepHelp from '../components/character/StepHelp';
import { getSkillTier } from '../data/skillTiers';
import { getSkillDieMaxValue } from '../logic/characterCalculations';
import { getScaleBudget } from '../logic/masterMode';
import { ARSENAL_BY_ID } from '../data/arsenal';
import {
  getReadyMadeStyles, createBlankStyle, applyCatalogToStyle,
} from '../data/fightingStylesCatalog';
import { FIGHTING_STYLE_PASSIVE_MODELS, createPassiveFromModel } from '../data/fightingStylePassiveModels';
import {
  STYLE_PASSIVE_PRESETS, SIGNATURE_MOVE_PRESETS,
  createStylePassiveFromPreset, createSignatureMoveFromPreset,
} from '../data/readyPresets';
import {
  calculateFightingStylePoints, calculateStyleInvestedPoints, calculateTotalInvestedPoints,
  calculatePassiveWeightBudget, validateStylePassives, calculateStyleEffects, getPostureLevel, calculateSignatureMoveBudget, validateSignatureMoves, formatArsenalSummary,
} from '../logic/characterCalculations';
import {
  rollExtraPackageSanityCost, checkBrokenSanityState, calculateVigor, getEffectiveMassCategory,
  calculateMaxSanity, rollAgingPenaltyAttributes, calculatePhysicalDamageBase,
  applyMassDamageModifier, calculateMaxVigor, formatPhysicalDamage,
  calculateCargaLimits, calculateMovement, // NOVO
} from '../logic/characterCalculations';
import UnifiedDistributionModal from '../components/modals/UnifiedDistributionModal';
import PhysicalParametersModal from '../components/modals/PhysicalParametersModal';
import FlashValue from '../components/FlashValue';
import ScrambleText from '../components/ScrambleText';
import StepLoadLine from '../components/StepLoadLine';
import { formatPhysicalDefense, DEFENSE_SKILLS } from '../logic/characterCalculations';


export default function CharacterCreate({ userId }) {
  const navigate = useNavigate();
  const { id: routeCharacterId } = useParams(); // presente em /characters/:id, ausente em /characters/new
  const [currentCharacterId, setCurrentCharacterId] = useState(routeCharacterId ?? null);
  const [isLoadingExisting, setIsLoadingExisting] = useState(!!routeCharacterId);
  const [loadError, setLoadError] = useState(null);
  const [currentStep, setCurrentStep] = useState('identity');
  const [activeModalPackage, setActiveModalPackage] = useState(null);
  const [sanityWarning, setSanityWarning] = useState(null);
  const [pendingAction, setPendingAction] = useState(null); // null | 'pdf' | 'save' | 'txt'
  const [saveError, setSaveError] = useState(null);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [physicalParamsOpen, setPhysicalParamsOpen] = useState(false);
  const [dbCheck, setDbCheck] = useState(null);
    // Remove: const [distributeQueue, setDistributeQueue] = useState([]);
  const [bulkDistributeOpen, setBulkDistributeOpen] = useState(false); const [character, setCharacter] = useState(() => normalizeCharacter());
  const ATLETISMO_SKILL_ID = 'atletismo'; // confirmar se bate com skills.js

  const draftKey = `ace-draft-${routeCharacterId ?? 'new'}`;

  // Versão da ficha que está no banco (ou foi salva por último). Serve pra saber
  // se há alterações não salvas e pra não gravar rascunho à toa.
  const [savedSnapshot, setSavedSnapshot] = useState(() => JSON.stringify(character));
  const savedSnapshotRef = useRef(savedSnapshot);
  const baseUpdatedAtRef = useRef(null); // updated_at do banco em que o rascunho se baseia
  const [draftNotice, setDraftNotice] = useState(null);
  const isDirty = JSON.stringify(character) !== savedSnapshot;

  function readDraft() {
    try {
      const raw = localStorage.getItem(draftKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      // Rascunhos antigos eram só o objeto da ficha, sem baseUpdatedAt.
      return parsed?.character ? parsed : { character: parsed, baseUpdatedAt: null };
    } catch {
      return null; // rascunho corrompido
    }
  }

  useEffect(() => {
    savedSnapshotRef.current = savedSnapshot;
  }, [savedSnapshot]);

  useEffect(() => {
    const draft = readDraft();

    if (!routeCharacterId) {
      if (draft) setCharacter(normalizeCharacter(draft.character));
      setIsLoadingExisting(false);
      return;
    }

    let cancelled = false;
    loadCharacter(routeCharacterId).then(({ data, error }) => {
      if (cancelled) return;
      if (error || !data) {
        if (draft) {
          setCharacter(normalizeCharacter(draft.character)); // sem conexão: usa o rascunho (RNF-03)
          baseUpdatedAtRef.current = draft.baseUpdatedAt ?? null;
        } else {
          setLoadError(error?.message || 'Ficha não encontrada.');
        }
      } else {
        const fromDb = normalizeCharacter(data.data);
        baseUpdatedAtRef.current = data.updated_at ?? null;
        setSavedSnapshot(JSON.stringify(fromDb));
        const draftMatchesDb = draft && draft.baseUpdatedAt === (data.updated_at ?? null);
        if (draftMatchesDb) {
          setCharacter(normalizeCharacter(draft.character)); // alterações não salvas deste aparelho
        } else {
          if (draft) {
            localStorage.removeItem(draftKey);
            setDraftNotice('O rascunho deste aparelho era de uma versão mais antiga e foi descartado; esta é a versão salva da ficha.');
          }
          setCharacter(fromDb);
        }
      }
      setIsLoadingExisting(false);
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeCharacterId]);

  // Rascunho local a cada 10s (RF-06), só quando algo mudou desde o último salvo.
  const characterRef = useRef(character);
  useEffect(() => {
    characterRef.current = character;
  }, [character]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (JSON.stringify(characterRef.current) === savedSnapshotRef.current) return;
      localStorage.setItem(
        draftKey,
        JSON.stringify({ character: characterRef.current, baseUpdatedAt: baseUpdatedAtRef.current })
      );
    }, 10000);
    return () => clearInterval(interval);
  }, [draftKey]);

  const isAgent = character.role === 'agente';

  const lifeStage = character.lifeStageId ? LIFE_STAGES[character.lifeStageId] : null;
  const freePackages = lifeStage?.freePackages ?? 0;
  const purchasedCount = character.purchasedBackgrounds.length;
  const isExtraPackage = purchasedCount >= freePackages;

  // Cálculo da Sorte Restante com base na Cotação da Idade
  // (custo por aspecto varia conforme a Fase da Vida escolhida)
  const remainingLuck = useMemo(() => {
    if (!lifeStage) return 0;
    let luck = lifeStage.initialLuck;
    const posCount = character.aspects.chosenPositiveIds.length;
    const negCount = character.aspects.chosenNegativeIds.length;

    if (character.lifeStageId === 'jovem') {
      luck -= posCount * 3;
      luck += negCount * 1;
    } else if (character.lifeStageId === 'adulto') {
      luck -= posCount * 1;
      luck += negCount * 1;
    } else if (character.lifeStageId === 'maduro') {
      luck -= posCount * 1;
      luck += negCount * 3;
    }
    return luck;
  }, [lifeStage, character.lifeStageId, character.aspects]);

  const skillTotalsFromBackgrounds = useMemo(() => {
    const totals = {};
    character.purchasedBackgrounds.forEach(({ allocations }) => {
      Object.entries(allocations).forEach(([skillId, points]) => {
        totals[skillId] = (totals[skillId] || 0) + points;
      });
    });
    return totals;
  }, [character.purchasedBackgrounds]);

  // Atributos vêm exclusivamente do +2 fixo de cada pacote comprado
  // (por enquanto qualquer atributo pode ser escolhido em qualquer pacote —
  // falta a relação pacote->atributos permitidos).
  const attributeTotalsFromBackgrounds = useMemo(() => {
    const totals = Object.fromEntries(Object.keys(ATTRIBUTES).map((id) => [id, 0]));
    character.purchasedBackgrounds.forEach(({ attributeId }) => {
      if (attributeId) totals[attributeId] = (totals[attributeId] || 0) + 2;
    });
    return totals;
  }, [character.purchasedBackgrounds]);

  const occupationBonuses = useMemo(() => {
    const { primaryId, secondaryId, freeAttribute } = character.occupation;
    if (!primaryId || !secondaryId) return { skillBonuses: {}, attributeBonuses: {} };
    return calculateOccupationBonuses(primaryId, secondaryId, freeAttribute);
  }, [character.occupation]);

  const classBonuses = useMemo(() => {
    const { classId, archetypeId, weaponChoiceSkillId } = character.classPath;
    if (!isAgent || !classId || !archetypeId) {
      return { attributeBonuses: {}, skillBonuses: {}, notes: [] };
        }
    return calculateClassBonuses(classId, archetypeId, weaponChoiceSkillId);
  }, [isAgent, character.classPath]);

  // finalSkillTotals = SÓ o nível "puro" das perícias (o que decide o dado).
  // Ocupação e Classe/Arquétipo dão bônus no RESULTADO da rolagem, não no
  // nível — não podem entrar aqui, ou o dado mostrado fica errado.
  const finalSkillTotals = skillTotalsFromBackgrounds;

  // Bônus de resultado (somam depois de rolar, nunca mudam o dado) —
  // Ocupação (+5/+3) e Classe/Arquétipo (+2/+3) funcionam da mesma forma.
  const skillResultBonuses = useMemo(() => {
    const bonuses = {};
    Object.entries(occupationBonuses.skillBonuses).forEach(([skillId, bonus]) => {
      bonuses[skillId] = (bonuses[skillId] || 0) + bonus;
    });
    Object.entries(classBonuses.skillBonuses).forEach(([skillId, bonus]) => {
      bonuses[skillId] = (bonuses[skillId] || 0) + bonus;
    });
    return bonuses;
  }, [occupationBonuses, classBonuses]);

  const finalAttributeTotals = useMemo(() => {
    const totals = { ...attributeTotalsFromBackgrounds };
    Object.entries(occupationBonuses.attributeBonuses).forEach(([attrId, bonus]) => {
      totals[attrId] = (totals[attrId] || 0) + bonus;
    });
    Object.entries(classBonuses.attributeBonuses).forEach(([attrId, bonus]) => {
      totals[attrId] = (totals[attrId] || 0) + bonus;
    });
    (character.agingPenalty?.halvedAttributeIds || []).forEach((attrId) => {
      totals[attrId] = Math.floor((totals[attrId] || 0) / 2);
    });
    return totals;
  }, [attributeTotalsFromBackgrounds, occupationBonuses, classBonuses, character.agingPenalty]);
  const isBroken = checkBrokenSanityState(purchasedCount);

  const [modelModalOpen, setModelModalOpen] = useState(false);
  const [abilityModalOpen, setAbilityModalOpen] = useState(false);

  const pendingConsequences = useMemo(() => {
    if (!character.lifeStageId) return [];
    return calculatePendingConsequences(character.lifeStageId, purchasedCount);
  }, [character.lifeStageId, purchasedCount]);

  // Quantos Aspectos Negativos Graves o personagem precisa ter (por excesso
  // de pacotes). Usa o catálogo normal de Aspectos Negativos — não existe
  // uma lista separada de "graves", como confirmado.
  const graveAspectsNeeded = pendingConsequences
    .filter((slot) => slot.type === 'aspecto_negativo_grave')
    .reduce((sum, slot) => sum + slot.count, 0);

  const [swappingGraveIndex, setSwappingGraveIndex] = useState(null);

  function allSelectedAspectIds(excludeExcess = false) {
    return [
      ...character.aspects.mandatoryIds,
      ...character.aspects.chosenPositiveIds,
      ...character.aspects.chosenNegativeIds,
      ...(excludeExcess ? [] : character.aspects.excessNegativeIds),
    ];
  }

  function handleRollGraveAspects() {
    const missing = graveAspectsNeeded - character.aspects.excessNegativeIds.length;
    if (missing <= 0) return;
    const rolled = rollRandomNegativeAspects(missing, allSelectedAspectIds());
    setCharacter((c) => ({
      ...c,
      aspects: {
        ...c.aspects,
        excessNegativeIds: [...c.aspects.excessNegativeIds, ...rolled.map((a) => a.id)],
      },
    }));
  }
  function buildSteps(isAgent, masterEnabled) {
    const steps = [
      { id: 'identity', label: 'Detalhes do Personagem' },
      { id: 'lifeStage', label: 'Fase da Vida' },
      { id: 'backgrounds', label: 'Antecedentes' },
      { id: 'aspects', label: 'Aspectos' },
    ];
    if (isAgent) steps.push({ id: 'classPath', label: 'Classe & Caminho' });
    steps.push(
      { id: 'customSkills', label: 'Habilidades' },
      { id: 'occupation', label: 'Ocupação' },
      { id: 'fightingStyle', label: 'Estilo de Luta' },
      { id: 'inventory', label: 'Inventário' },
    );
    if (masterEnabled) steps.push({ id: 'masterGrants', label: 'Concessões do Mestre' });
    steps.push(
      { id: 'review', label: 'Validar' },
      { id: 'export', label: 'Salvar & Exportar' },
    );
    return steps.map((s, i) => ({ ...s, label: `${i + 1}. ${s.label}` }));
  }
  function handleSwapGraveAspect(index, newId) {
    setCharacter((c) => {
      const ids = [...c.aspects.excessNegativeIds];
      ids[index] = newId;
      return { ...c, aspects: { ...c.aspects, excessNegativeIds: ids } };
    });
    setSwappingGraveIndex(null);
  }

  // Trauma (Fobia/Mania) obrigatório — Jovem, 1º pacote extra
  const traumaNeeded = pendingConsequences
    .filter((slot) => slot.type === 'trauma')
    .reduce((sum, slot) => sum + slot.count, 0);

  const [swappingTraumaIndex, setSwappingTraumaIndex] = useState(null);

  function handleRollTrauma() {
    const missing = traumaNeeded - character.traumaIds.length;
    if (missing <= 0) return;
    const rolled = rollRandomTraumas(missing, character.traumaIds);
    setCharacter((c) => ({
      ...c,
      traumaIds: [...c.traumaIds, ...rolled.map((t) => t.id)],
    }));
  }

  function handleSwapTrauma(index, newId) {
    setCharacter((c) => {
      const ids = [...c.traumaIds];
      ids[index] = newId;
      return { ...c, traumaIds: ids };
    });
    setSwappingTraumaIndex(null);
  }

  // Vigor oficial: dado máximo de Resistência + dado máximo de Constituição
  const vigor = useMemo(() => {
    return calculateVigor(finalSkillTotals.resistencia || 0, finalSkillTotals.constituicao || 0);
  }, [finalSkillTotals]);
  const archetypeShifts = useMemo(() => {
    const bonus = ARCHETYPE_BONUSES[character.classPath.archetypeId];
    if (!bonus?.massShift) return {};
    return { [bonus.massShift.axis]: bonus.massShift.amount };
  }, [character.classPath.archetypeId]);

  const massInfo = useMemo(() => {
    if (!character.weightKg) return null;
    return getEffectiveMassCategory(character.weightKg, {
      forcaLevel: finalSkillTotals.forca || 0,
      constituicaoLevel: finalSkillTotals.constituicao || 0,
      resistenciaLevel: finalSkillTotals.resistencia || 0,
      archetypeShifts,
    });
  }, [character.weightKg, finalSkillTotals, archetypeShifts]);

  const massAdjustedVigor = useMemo(() => {
    if (!massInfo) return { value: vigor, note: 'Informe o peso pra somar o Vigor Base da Massa.' };
    return {
      value: calculateMaxVigor(massInfo.vigor.category, finalSkillTotals.resistencia || 0, finalSkillTotals.constituicao || 0),
      note: null,
    };
  }, [massInfo, vigor, finalSkillTotals]);

  const physicalDamage = useMemo(() => {
    if (!massInfo) return null;
    const baseDamage = calculatePhysicalDamageBase(
      finalAttributeTotals.existencia || 0,
      finalSkillTotals.forca || 0,
      finalSkillTotals.combate || 0
    );
    return applyMassDamageModifier(baseDamage, massInfo.damage.category.id);
  }, [massInfo, finalAttributeTotals, finalSkillTotals]);
  const cargaInfo = useMemo(() => {
    if (!character.weightKg) return null;
    return calculateCargaLimits(character.weightKg, finalSkillTotals.forca || 0);
  }, [character.weightKg, finalSkillTotals]);

  const movementInfo = useMemo(() => {
    if (!character.weightKg) return null;
    return calculateMovement(finalSkillTotals[ATLETISMO_SKILL_ID] || 0, character.weightKg);
  }, [character.weightKg, finalSkillTotals]);
  const maxSanity = useMemo(
    () => calculateMaxSanity(character.purchasedBackgrounds, freePackages, 12, character.selectedAbilities),
    [character.purchasedBackgrounds, freePackages, character.selectedAbilities]
  );
  const totalFightingStylePoints = useMemo(
    () => calculateFightingStylePoints(finalSkillTotals.combate || 0, character.classPath.archetypeId),
    [finalSkillTotals, character.classPath.archetypeId]
  );
  const hasFightingStylePoints = totalFightingStylePoints > 0;
  const STEPS = useMemo(
    () => buildSteps(isAgent, !!character.masterMode?.enabled),
    [isAgent, character.masterMode?.enabled]
  );
  const stepIndex = STEPS.findIndex((s) => s.id === currentStep);
  const goNext = () => setCurrentStep(STEPS[Math.min(stepIndex + 1, STEPS.length - 1)].id);
  const goBack = () => setCurrentStep(STEPS[Math.max(stepIndex - 1, 0)].id);
  const totalInvestedStylePoints = useMemo(
    () => calculateTotalInvestedPoints(character.fightingStyles),
    [character.fightingStyles]
  );
  const remainingStylePoints = totalFightingStylePoints - totalInvestedStylePoints;

  function handleAddBlankStyle() {
    setCharacter((c) => ({ ...c, fightingStyles: [...c.fightingStyles, createBlankStyle()] }));
  }
  function handleRemoveStyle(styleId) {
    setCharacter((c) => ({
      ...c,
      fightingStyles: c.fightingStyles.filter((s) => s.id !== styleId),
      activeFightingStyleId: c.activeFightingStyleId === styleId ? null : c.activeFightingStyleId,
    }));
  }
  function handleUpdateStyle(styleId, updater) {
    setCharacter((c) => ({
      ...c,
      fightingStyles: c.fightingStyles.map((s) => (s.id === styleId ? updater(s) : s)),
    }));
  }
  function handleApplyCatalogToStyle(styleId, catalogEntry) {
    handleUpdateStyle(styleId, (s) => applyCatalogToStyle(s, catalogEntry));
  }
  function handleSetStyleName(styleId, name) {
    handleUpdateStyle(styleId, (s) => ({ ...s, name }));
  }
  function handleSetAxisPoints(styleId, axisId, value) {
    handleUpdateStyle(styleId, (s) => ({ ...s, eixos: { ...s.eixos, [axisId]: Math.max(0, value) } }));
  }
  function handleSetPosturePoints(styleId, postureId, value) {
    handleUpdateStyle(styleId, (s) => ({ ...s, postura: { ...s.postura, [postureId]: Math.max(0, value) } }));
  }
  function handleAddBlankPassive(styleId) {
    handleUpdateStyle(styleId, (s) => ({
      ...s,
      passives: [...s.passives, { instanceId: `${Date.now()}-${Math.random()}`, names: [], weight: 1, category: null, conditional: null, description: '' }],
    }));
  }
  function handleAddPassiveFromModel(styleId, model) {
    handleUpdateStyle(styleId, (s) => ({
      ...s,
      passives: [...s.passives, { ...createPassiveFromModel(model), weight: getEffectWeight(model.names) }],
    }));
  }
  function handleRemovePassive(styleId, instanceId) {
    handleUpdateStyle(styleId, (s) => ({
      ...s,
      passives: s.passives.filter((p) => p.instanceId !== instanceId),
    }));
  }
  function handleTogglePassiveEffectName(styleId, instanceId, effectName) {
    handleUpdateStyle(styleId, (s) => ({
      ...s,
      passives: s.passives.map((p) => {
        if (p.instanceId !== instanceId) return p;
        const names = p.names.includes(effectName)
          ? p.names.filter((n) => n !== effectName)
          : [...p.names, effectName];
        const weight = names.length ? Math.max(1, getEffectWeight(names) - (p.conditional ? 1 : 0)) : 1;
        return { ...p, names, weight };
      }),
    }));
  }
  function handleSetPassiveCategory(styleId, instanceId, category) {
    handleUpdateStyle(styleId, (s) => ({
      ...s,
      passives: s.passives.map((p) => (p.instanceId === instanceId ? { ...p, category } : p)),
    }));
  }
  function handleTogglePassiveConditional(styleId, instanceId) {
    handleUpdateStyle(styleId, (s) => ({
      ...s,
      passives: s.passives.map((p) => {
        if (p.instanceId !== instanceId) return p;
        const conditional = p.conditional ? null : { description: '' };
        const weight = p.names.length ? Math.max(1, getEffectWeight(p.names) - (conditional ? 1 : 0)) : 1;
        return { ...p, conditional, weight };
      }),
    }));
  }
  function handleSetPassiveConditionalDescription(styleId, instanceId, description) {
    handleUpdateStyle(styleId, (s) => ({
      ...s,
      passives: s.passives.map((p) => (p.instanceId === instanceId ? { ...p, conditional: { ...p.conditional, description } } : p)),
    }));
  }
  function handleSetPassiveDescription(styleId, instanceId, description) {
    handleUpdateStyle(styleId, (s) => ({
      ...s,
      passives: s.passives.map((p) => (p.instanceId === instanceId ? { ...p, description } : p)),
    }));

  }
  function handleAddSignatureMove(styleId) {
    handleUpdateStyle(styleId, (s) => ({
      ...s,
      signatureMoves: [
        ...(s.signatureMoves ?? []),
        {
          instanceId: `${Date.now()}-${Math.random()}`,
          abilityId: null,
          name: 'Novo Golpe',
          trigger: { type: 'Ativo', detail: '' },
          contextText: '',
          conditional: null,
          cost: { weight: 1, form: COST_FORMS_BY_WEIGHT[1][0] },
          effect: { weight: 1, names: [], description: '' },
        },
      ],
    }));
  }
  function handleUpdateSignatureMove(styleId, instanceId, updater) {
    handleUpdateStyle(styleId, (s) => ({
      ...s,
      signatureMoves: (s.signatureMoves ?? []).map((m) => (m.instanceId === instanceId ? updater(m) : m)),
    }));
  }
  function handleRemoveSignatureMove(styleId, instanceId) {
    handleUpdateStyle(styleId, (s) => ({
      ...s,
      signatureMoves: (s.signatureMoves ?? []).filter((m) => m.instanceId !== instanceId),
    }));
  }

  function handleAddStylePassiveFromPreset(styleId, presetId) {
    const preset = STYLE_PASSIVE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    handleUpdateStyle(styleId, (s) => ({ ...s, passives: [...s.passives, createStylePassiveFromPreset(preset)] }));
  }
  function handleAddSignatureMoveFromPreset(styleId, presetId) {
    const preset = SIGNATURE_MOVE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    handleUpdateStyle(styleId, (s) => ({ ...s, signatureMoves: [...(s.signatureMoves ?? []), createSignatureMoveFromPreset(preset)] }));
  }

  function handleSelectLifeStage(id) {
    const stage = LIFE_STAGES[id];
    const halvedAttributeIds = stage.agingPenalty
      ? rollAgingPenaltyAttributes(stage.agingPenalty.eligibleAttributes, stage.agingPenalty.minCount)
      : [];

    setCharacter((c) => ({
      ...c,
      lifeStageId: id,
      purchasedBackgrounds: [],
      aspects: { mandatoryIds: [], chosenPositiveIds: [], chosenNegativeIds: [], excessNegativeIds: [] },
      traumaIds: [],
      agingPenalty: { halvedAttributeIds },
    }));
    setSanityWarning(null);
  }
  function handleSwapAgingAttribute(index, newId) {
    setCharacter((c) => {
      const ids = [...c.agingPenalty.halvedAttributeIds];
      ids[index] = newId;
      return { ...c, agingPenalty: { halvedAttributeIds: ids } };
    });
  }
  function handleRerollAgingPenalty() {
    const stage = LIFE_STAGES.maduro;
    const halvedAttributeIds = rollAgingPenaltyAttributes(stage.agingPenalty.eligibleAttributes, stage.agingPenalty.minCount);
    setCharacter((c) => ({ ...c, agingPenalty: { halvedAttributeIds } }));
  }
  function handlePurchaseBackground(packageId) {
    setCharacter((c) => {
      const isExtra = c.purchasedBackgrounds.length >= freePackages;
      const sanityCost = isExtra ? rollExtraPackageSanityCost() : 0;
      setSanityWarning(isExtra ? `Pacote extra adicionado: -${sanityCost} de Sanidade Máxima.` : null);
      return {
        ...c,
        purchasedBackgrounds: [
          ...c.purchasedBackgrounds,
          { packageId, allocations: {}, attributeId: null, sanityCost },
        ],
      };
    });
  }

  function handleRemoveBackground(index) {
    setCharacter((c) => {
      const updated = [...c.purchasedBackgrounds];
      updated.splice(index, 1);
      return { ...c, purchasedBackgrounds: updated };
    });
    setSanityWarning(null);
  }

  function openDistributionModal(instanceIndex) {
    const entry = character.purchasedBackgrounds[instanceIndex];
    setActiveModalPackage({ packageId: entry.packageId, instanceIndex });
  }

  function handleDistributeAllPending() {
    setBulkDistributeOpen(true);
  }
  function handleConfirmBulkDistribution(results) {
    setCharacter((c) => {
      const updated = [...c.purchasedBackgrounds];
      Object.entries(results).forEach(([instanceIndex, { allocations, attributeId }]) => {
        updated[instanceIndex] = { ...updated[instanceIndex], allocations, attributeId };
      });
      return { ...c, purchasedBackgrounds: updated };
    });
    setBulkDistributeOpen(false);
  }
  function handleConfirmBackground({ allocations, attributeId, chosenSkills }) {
    setCharacter((c) => {
      const updated = [...c.purchasedBackgrounds];
      updated[activeModalPackage.instanceIndex] = {
        ...updated[activeModalPackage.instanceIndex],
        allocations,
        attributeId,
        chosenSkills,
      };
      return { ...c, purchasedBackgrounds: updated };
    });
    setActiveModalPackage(null);
  }

  function handleCloseModal() {
    setActiveModalPackage(null);
  }

  function handleAddCustomSkill() {
    setCharacter((c) => ({
      ...c,
      customSkills: [
        ...c.customSkills,
        { name: '', skillId: '', cost: '1_vigor', effectType: 'facilitar', narrative: '' },
      ],
    }));
  }
  function handleToggleAbility(abilityId) {
    setCharacter((c) => {
      const exists = c.selectedAbilities.some((a) => a.abilityId === abilityId);
      if (exists) {
        return { ...c, selectedAbilities: c.selectedAbilities.filter((a) => a.abilityId !== abilityId) };
      }
      return { ...c, selectedAbilities: [...c.selectedAbilities, { abilityId, contextText: '' }] };
    });
  }
  function handleCreateBlankAbility() {
    setCharacter((c) => ({
      ...c,
      selectedAbilities: [
        ...c.selectedAbilities,
        {
          instanceId: `${Date.now()}-${Math.random()}`,
          abilityId: null,
          name: 'Nova Habilidade',
          sanityCost: rollExtraPackageSanityCost(),
          trigger: { type: 'Ativo', detail: '' },
          contextText: '',
          conditional: null,
          cost: { weight: 1, form: COST_FORMS_BY_WEIGHT[1][0] },
          effect: { weight: 1, names: [], description: '' },
        },
      ],
    }));
  }
  function handleSelectAbilityFromCatalog(ability) {
    setCharacter((c) => ({
      ...c,
      selectedAbilities: [
        ...c.selectedAbilities,
        {
          instanceId: `${Date.now()}-${Math.random()}`,
          abilityId: ability.id,
          sanityCost: ability.category === 'assinatura' ? 0 : rollExtraPackageSanityCost(),
          name: ability.name,
          trigger: { ...ability.trigger },
          contextText: '',
          conditional: ability.conditional ? { ...ability.conditional } : null,
          cost: { ...ability.cost },
          effect: { weight: ability.effect.weight, names: [...ability.effect.names], description: ability.effect.description },
        },
      ],
    }));
    setAbilityModalOpen(false);
    setModelModalOpen(false);
  }

  function handleRemoveAbility(instanceId) {
    setCharacter((c) => ({
      ...c,
      selectedAbilities: c.selectedAbilities.filter((a) => a.instanceId !== instanceId),
    }));
  }

  function handleUpdateAbility(instanceId, updater) {
    setCharacter((c) => ({
      ...c,
      selectedAbilities: c.selectedAbilities.map((a) => (a.instanceId === instanceId ? updater(a) : a)),
    }));
  }


  function handleSetAbilityContext(abilityId, text) {
    setCharacter((c) => ({
      ...c,
      selectedAbilities: c.selectedAbilities.map((a) => (a.abilityId === abilityId ? { ...a, contextText: text } : a)),
    }));
  }

  function handleExportPdf() {
    // UC-04: a "burocracia" roda antes da geração real do PDF.
    setPendingAction('pdf');
  }

  function handleSaveCharacter() {
    setSaveError(null);
    setSaveSuccess(false);
    setPendingAction('save');
  }

  function handleDownloadTxt() {
    setPendingAction('txt');
  }
  const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR') : 'sem data');

  async function handleCheckDb() {
    if (!currentCharacterId) {
      setDbCheck('Esta ficha ainda não foi salva no banco.');
      return;
    }
    setDbCheck('Conferindo...');
    const check = await verifySavedCharacter(currentCharacterId, character);
    setDbCheck(
      check.ok
        ? `✓ O banco tem exatamente esta versão (atualizada em ${fmtDate(check.updatedAt)}).`
        : `✗ ${check.reason} Banco: versão de ${fmtDate(check.updatedAt)}. A tela pode ter alterações não salvas ou um rascunho antigo.`
    );
  }

  function handleReloadFromDb() {
    if (!currentCharacterId) return;
    localStorage.removeItem(draftKey);
    window.location.reload();
  }
  async function handleLoaderComplete() {
    const action = pendingAction;
    setPendingAction(null);
    try {
      setSaveError(null);
      await runLoaderAction(action);
    } catch (err) {
      console.error(err);
      setSaveSuccess(false);
      setSaveError(`Falha na ação "${action}": ${err?.message ?? err}`);
    }
  }

  async function runLoaderAction(action) {

    const exportParams = {
      character, lifeStage, finalAttributeTotals, finalSkillTotals, skillResultBonuses,
      vigor, massAdjustedVigor, physicalDamage, maxSanity, remainingLuck, classBonuses, isAgent,
      cargaInfo, movementInfo, // NOVO
    };

    if (action === 'pdf') {
      // Básico e sem estilização por enquanto — mesma estrutura da ficha,
      // só que já em PDF de verdade (melhor pra quem usa pelo celular).
      downloadCharacterSheetPdf(exportParams, `${character.name || 'ficha-ace'}.pdf`);
      return;
    }

    if (action === 'txt') {
      const text = generateCharacterSheetText(exportParams);
      downloadCharacterSheetText(text, `${character.name || 'ficha-ace'}.txt`);
      return;
    }

    if (action === 'save') {
      if (!userId) {
        setSaveError('Você precisa estar logado para salvar a ficha.');
        return;
      }
      const { data, error } = await saveCharacterToSupabase(userId, character, currentCharacterId, baseUpdatedAtRef.current);      
      if (error) {
        
        setSaveError(error.message);
      } else {
        setSaveSuccess(true);
        // Só descarta o rascunho local depois de conferir que o banco guardou a mesma ficha.
        verifySavedCharacter(data?.id ?? currentCharacterId, character).then((check) => {
          if (check.ok) {
            localStorage.removeItem(draftKey);
            setDbCheck(`✓ Salva e conferida no banco (versão de ${fmtDate(check.updatedAt)}).`);
          } else {
            setSaveSuccess(false);
            setSaveError(`A ficha foi enviada, mas o banco não devolveu a mesma versão. ${check.reason} O rascunho deste aparelho foi mantido.`);
          }
        });
        baseUpdatedAtRef.current = data?.updated_at ?? null;
        setSavedSnapshot(JSON.stringify(character));
        // Primeira vez salvando (era INSERT): guarda o id pra próximos
        // saves virarem UPDATE em vez de criar fichas duplicadas, e troca
        // a URL pra /characters/:id sem recarregar a página.
        if (!currentCharacterId && data?.id) {
          setCurrentCharacterId(data.id);
          navigate(`/characters/${data.id}`, { replace: true });
        }
      }
    }
  }

  if (isLoadingExisting) {
    return <div className="theme-root-loading-placeholder p-6 text-sm opacity-70">Carregando ficha...</div>;
  }

  if (loadError) {
    return (
      <div className="p-6">
        <p className="text-sm text-red-500 mb-4">{loadError}</p>
        <button onClick={() => navigate('/characters')} className="px-4 py-2 border rounded text-sm">
          ← Voltar pra lista
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col md:flex-row h-full">
      {/* Navegação lateral no Desktop / Barra deslizável no Mobile */}
      <aside className="w-full md:w-60 border-b md:border-b-0 md:border-r bg-white p-3 md:p-4 shrink-0">
        <button onClick={() => navigate('/dashboard')} className="text-xs text-gray-400 hover:text-gray-600 mb-2 block">
          ← Voltar ao Dashboard
        </button>
        <h1 className="text-sm font-semibold text-gray-400 uppercase mb-2 hidden md:block">Ficha ACE</h1>
        {isDirty && <p className="text-xs text-amber-600 mb-2">● Alterações não salvas</p>}

        {/* Contêiner de passos: scroll horizontal no mobile, vertical no desktop */}
        <div className="flex flex-row md:flex-col gap-1 overflow-x-auto md:overflow-visible pb-1 md:pb-0 no-scrollbar">
          {STEPS.map((step, i) => (
            <button
              key={step.id}
              onClick={() => setCurrentStep(step.id)}
              className={`step-nav-item ${step.id === currentStep ? 'is-active' : ''} whitespace-nowrap md:whitespace-normal text-left px-3 py-1.5 md:py-2 rounded text-xs md:text-sm shrink-0 md:w-full ${step.id === currentStep
                ? 'bg-gray-900 text-white'
                : i < stepIndex
                  ? 'text-gray-700 hover:bg-gray-100'
                  : 'text-gray-400 hover:bg-gray-100'
                }`}
            >
              {step.label}
              {step.id === currentStep && <span className="block-cursor" aria-hidden="true" />}
            </button>
          ))}
        </div>
      </aside>

      {/* Conteúdo principal com scroll independente e padding reduzido no mobile */}
      <main className="step-main flex-1 p-4 md:p-6 max-w-2xl overflow-y-auto">
        {draftNotice && (
          <div className="mb-4 text-xs px-3 py-2 rounded bg-amber-50 text-amber-700 border border-amber-200">
            {draftNotice}
          </div>
        )}
                <StepLoadLine stepKey={currentStep} label={(STEPS[stepIndex]?.label ?? '').replace(/^\d+\.\s*/, '')} />
        <StepHelp key={currentStep} stepId={currentStep} />
        {/* Step 1: Detalhes */}
        {currentStep === 'identity' && (
          <section>
            <h2 className="text-xl font-semibold mb-4">Detalhes do Personagem</h2>
            <label className="block text-sm mb-1">Nome do personagem</label>
            <input
              className="w-full border rounded px-3 py-2 mb-4"
              value={character.name}
              onChange={(e) => setCharacter((c) => ({ ...c, name: e.target.value }))}
            />
            <label className="block text-sm mb-1">Conceito</label>
            <textarea
              className="w-full border rounded px-3 py-2 mb-4"
              rows={3}
              value={character.concept}
              onChange={(e) => setCharacter((c) => ({ ...c, concept: e.target.value }))}
              placeholder="Quem ele é no mundo de ACE."
            />
            <label className="block text-sm mb-1">Papel</label>
            <div className="flex gap-2">
              {['civil', 'agente'].map((role) => (
                <button
                  key={role}
                  onClick={() => setCharacter((c) => ({ ...c, role }))}
                  className={`px-4 py-2 rounded border text-sm capitalize ${character.role === role ? 'bg-gray-900 text-white' : ''
                    }`}
                >
                  {role}
                </button>
              ))}
            </div>
            <label className="block text-sm mb-1 mt-4">Peso (kg) <span className="text-red-500">*</span></label>
            <input
              type="number"
              min={1}
              className={`w-full border rounded px-3 py-2 ${!character.weightKg ? 'border-red-400' : ''}`}
              value={character.weightKg ?? ''}
              onChange={(e) =>
                setCharacter((c) => ({ ...c, weightKg: e.target.value ? Number(e.target.value) : null }))
              }
              placeholder="Ex: 78"
            />
            {!character.weightKg && (
              <p className="text-xs text-red-500 mt-1">Obrigatório: define a Categoria de Massa, o Vigor, o Dano Físico, a Carga e o Movimento.</p>
            )}

            {[
              ['gender', 'Gênero'],
              ['sexuality', 'Sexualidade'],
              ['religion', 'Religião'],
              ['maritalStatus', 'Estado Civil'],
              ['height', 'Altura (ex: 1,75m)'],
            ].map(([field, label]) => (
              <div key={field}>
                <label className="block text-sm mb-1 mt-4">{label}</label>
                <input
                  className="w-full border rounded px-3 py-2"
                  value={character[field] ?? ''}
                  onChange={(e) => setCharacter((c) => ({ ...c, [field]: e.target.value }))}
                />
              </div>
            ))}
            <label className="block text-sm mb-1 mt-4">Aparência</label>
            <textarea
              className="w-full border rounded px-3 py-2"
              rows={2}
              value={character.appearance ?? ''}
              onChange={(e) => setCharacter((c) => ({ ...c, appearance: e.target.value }))}
            />
            <label className="block text-sm mb-1 mt-4">Curiosidades gerais</label>
            <textarea
              className="w-full border rounded px-3 py-2"
              rows={2}
              value={character.curiosities ?? ''}
              onChange={(e) => setCharacter((c) => ({ ...c, curiosities: e.target.value }))}
            />

            <label className="flex items-start gap-2 text-sm mt-6 border rounded p-3">
              <input
                type="checkbox"
                className="mt-1"
                checked={!!character.masterMode?.enabled}
                onChange={() =>
                  setCharacter((c) => ({ ...c, masterMode: { ...(c.masterMode ?? {}), enabled: !c.masterMode?.enabled } }))
                }
              />
              <span>
                <strong>Modo Mestre</strong>
                <span className="block text-xs text-gray-500">
                  Liga um passo extra com as concessões que dependem do Mestre: Escala, Passiva Natural e Armas Naturais.
                </span>
              </span>
            </label>
          </section>
        )}

        {/* Step 2: Fase da Vida */}
        {currentStep === 'lifeStage' && (
          <section>
            <h2 className="text-xl font-semibold mb-2">Fase da Vida</h2>
            <p className="text-sm text-gray-500 mb-4">
              Define o saldo de Sorte Inicial, a quantidade de pacotes de antecedentes gratuitos e
              os aspectos obrigatórios de idade.
            </p>
            <div className="grid grid-cols-1 gap-3">
              {Object.values(LIFE_STAGES).map((stage) => {
                const selected = character.lifeStageId === stage.id;
                return (
                  <button
                    key={stage.id}
                    onClick={() => handleSelectLifeStage(stage.id)}
                    className={`text-left border rounded p-3 ${selected ? 'border-gray-900 bg-gray-50' : ''}`}
                  >
                    <div className="font-medium">{stage.label}</div>
                    {selected && (
                      <div className="text-sm text-gray-600 mt-1">
                        Sorte Inicial: <strong>{stage.initialLuck}</strong> · Pacotes Grátis:{' '}
                        <strong>{stage.freePackages}</strong>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
            {character.lifeStageId === 'maduro' && (
              <div className="border rounded p-3 mt-3">
                <div className="font-medium text-sm mb-1">Penalidade de Idade</div>
                <p className="text-xs text-gray-500 mb-2">
                  Atributos cortados pela metade (mínimo 2, sorteado — pode trocar manualmente):
                </p>
                <div className="space-y-1">
                  {character.agingPenalty.halvedAttributeIds.map((attrId, i) => (
                    <div key={i} className="flex items-center justify-between text-xs">
                      <span><ScrambleText text={ATTRIBUTES[attrId]?.label ?? attrId} /></span>
                      <select
                        className="border rounded px-2 py-1"
                        value={attrId}
                        onChange={(e) => handleSwapAgingAttribute(i, e.target.value)}
                      >
                        {LIFE_STAGES.maduro.agingPenalty.eligibleAttributes.map((id) => (
                          <option key={id} value={id}>
                            {ATTRIBUTES[id].label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
                <button onClick={handleRerollAgingPenalty} className="mt-2 text-xs px-2 py-1 rounded border">
                  Sortear novamente todos
                </button>
              </div>
            )}
          </section>
        )}

        {/* Step 3: Antecedentes */}
        {currentStep === 'backgrounds' && (
          <section>
            <h2 className="text-xl font-semibold mb-2">Antecedentes & Atributos</h2>
            {!lifeStage ? (
              <p className="text-sm text-gray-500">Selecione a Fase da Vida primeiro.</p>
            ) : (
              <>
                <div className="mb-6">
                  <h3 className="font-medium mb-2">Atributos</h3>
                  <p className="text-xs text-gray-500 mb-2">
                    Cada pacote comprado concede +2 fixo a um Atributo, escolhido no próprio modal
                    de distribuição.
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    {Object.entries(ATTRIBUTES).map(([id, attr]) => (
                      <div key={id} className="flex items-center justify-between text-sm">
                        <span>{attr.label}</span>
                        <strong>{attributeTotalsFromBackgrounds[id] ?? 0}</strong>
                      </div>
                    ))}
                  </div>
                </div>

                <h3 className="font-medium mb-2">Pacotes de Antecedentes</h3>
                <p className="text-sm text-gray-500 mb-3">
                  {purchasedCount} de {freePackages} pacotes gratuitos utilizados.
                  {isExtraPackage && <span className="text-amber-600"> Custo em Sanidade (1d6 + 6) ativo.</span>}
                </p>

                {sanityWarning && (
                  <div className="mb-3 text-sm px-3 py-2 rounded bg-amber-50 text-amber-700 border border-amber-200">
                    ⚠ {sanityWarning}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 mb-4">
                  {Object.values(BACKGROUND_PACKAGES).map((pkg) => (
                    <button
                      key={pkg.id}
                      onClick={() => handlePurchaseBackground(pkg.id)}
                      className="text-left border rounded p-3 hover:bg-gray-50"
                    >
                      <div className="font-medium">{pkg.label}</div>
                      <div className="text-sm text-gray-500">{pkg.pointsPerPurchase} aumentos por compra — clique para comprar</div>
                    </button>
                  ))}
                </div>

                {character.purchasedBackgrounds.length > 0 && (
                  <div className="mb-4">
                    <div className="flex items-center justify-between mb-2">
                      <h3 className="font-medium">Pacotes Comprados</h3>
                      {character.purchasedBackgrounds.some((e) => Object.keys(e.allocations).length === 0 && e.packageId !== 'interesses') && (<button onClick={handleDistributeAllPending} className="text-xs px-3 py-1.5 rounded border bg-gray-50">
                        Distribuir tudo pendente
                      </button>
                      )}
                    </div>
                    <div className="space-y-2">
                      {character.purchasedBackgrounds.map((entry, index) => {
                        const pkg = BACKGROUND_PACKAGES[entry.packageId];
                        const isDistributed = Object.keys(entry.allocations).length > 0;
                        const allocatedPoints = Object.values(entry.allocations).reduce((a, b) => a + b, 0);
                        const freePoints = pkg.pointsPerPurchase - allocatedPoints;
                        return (
                          <div key={index} className="border rounded p-3 flex items-center justify-between">
                            <div>
                              <div className="font-medium text-sm">{pkg.label} #{index + 1}</div>
                              <div className="text-xs text-gray-400">
                                {isDistributed
                                  ? freePoints > 0
                                    ? `✓ Distribuído · ${freePoints} ponto(s) livre(s)`
                                    : '✓ Distribuído'
                                  : 'Pendente de distribuição'}
                                {index >= freePackages && ` · Extra (-${entry.sanityCost} Sanidade)`}
                              </div>
                            </div>
                            <div className="flex gap-2">
                              <button onClick={() => openDistributionModal(index)} className="text-xs px-2 py-1 rounded border">
                                {isDistributed ? 'Editar' : 'Distribuir'}
                              </button>
                              <button onClick={() => handleRemoveBackground(index)} className="text-xs px-2 py-1 rounded border text-red-500">
                                Remover
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="text-sm border-t pt-3">
                  Sanidade Máxima Atual: <strong><FlashValue value={maxSanity} /></strong>
                  {isBroken && (
                    <div className="text-red-600 mt-1 font-medium">
                      A Beira da Loucura — Sanidade travada em 1 permanente.
                    </div>
                  )}
                </div>

                {pendingConsequences.length > 0 && (
                  <div className="text-sm border-t pt-3 mt-3">
                    <div className="font-medium mb-2">Consequências</div>

                    {graveAspectsNeeded > 0 && (
                      <div className="border rounded p-2 mb-2">
                        <div className="flex items-center justify-between">
                          <span className="font-medium">Aspecto Negativo Grave</span>
                          <span className="text-xs text-gray-400">
                            {character.aspects.excessNegativeIds.length}/{graveAspectsNeeded}
                          </span>
                        </div>
                        <p className="text-xs text-gray-500 mt-1">
                          Sorteado do catálogo normal de Aspectos Negativos (não existe lista própria de
                          "graves").
                        </p>

                        {character.aspects.excessNegativeIds.length < graveAspectsNeeded && (
                          <button
                            onClick={handleRollGraveAspects}
                            className="mt-2 text-xs px-2 py-1 rounded border"
                          >
                            Sortear {graveAspectsNeeded - character.aspects.excessNegativeIds.length}{' '}
                            pendente(s)
                          </button>
                        )}

                        {character.aspects.excessNegativeIds.length > 0 && (
                          <div className="mt-2 space-y-1">
                            {character.aspects.excessNegativeIds.map((id, i) => {
                              const aspect = NEGATIVE_ASPECTS.find((a) => a.id === id);
                              return (
                                <div key={i} className="flex items-center justify-between text-xs">
                                  {swappingGraveIndex === i ? (
                                    <select
                                      autoFocus
                                      className="w-full border rounded px-2 py-1"
                                      defaultValue=""
                                      onChange={(e) => e.target.value && handleSwapGraveAspect(i, e.target.value)}
                                    >
                                      <option value="">Escolher manualmente...</option>
                                      {getManualNegativeAspectPool(allSelectedAspectIds()).map((opt) => (
                                        <option key={opt.id} value={opt.id}>
                                          {opt.label}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <>
                                      <span><ScrambleText text={aspect?.label ?? id} /></span>
                                      <button
                                        onClick={() => setSwappingGraveIndex(i)}
                                        className="text-gray-500 underline"
                                      >
                                        trocar
                                      </button>
                                    </>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {traumaNeeded > 0 && (
                      <div className="border rounded p-2 mb-2">
                        <div className="flex items-center justify-between">
                          <span className="font-medium">Trauma (Fobia ou Mania)</span>
                          <span className="text-xs text-gray-400">
                            {character.traumaIds.length}/{traumaNeeded}
                          </span>
                        </div>
                        <p className="text-xs text-gray-500 mt-1">
                          Sorteado do catálogo de Traumas (une Fobias e Manias numa lista só).
                        </p>

                        {character.traumaIds.length < traumaNeeded && (
                          <button onClick={handleRollTrauma} className="mt-2 text-xs px-2 py-1 rounded border">
                            Sortear {traumaNeeded - character.traumaIds.length} pendente(s)
                          </button>
                        )}

                        {character.traumaIds.length > 0 && (
                          <div className="mt-2 space-y-1">
                            {character.traumaIds.map((id, i) => {
                              const trauma = TRAUMAS.find((t) => t.id === id);
                              return (
                                <div key={i} className="flex items-center justify-between text-xs">
                                  {swappingTraumaIndex === i ? (
                                    <select
                                      autoFocus
                                      className="w-full border rounded px-2 py-1"
                                      defaultValue=""
                                      onChange={(e) => e.target.value && handleSwapTrauma(i, e.target.value)}
                                    >
                                      <option value="">Escolher manualmente...</option>
                                      {getManualTraumaPool(character.traumaIds).map((opt) => (
                                        <option key={opt.id} value={opt.id}>
                                          {opt.label}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <>
                                      <span>
                                        <ScrambleText text={trauma?.label ?? id} />
                                        {trauma?.description ? ` — ${trauma.description}` : ''}
                                      </span>
                                      <button
                                        onClick={() => setSwappingTraumaIndex(i)}
                                        className="text-gray-500 underline whitespace-nowrap ml-2"
                                      >
                                        trocar
                                      </button>
                                    </>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {pendingConsequences.filter(
                      (s) =>
                        s.type !== 'aspecto_negativo_grave' &&
                        s.type !== 'trauma' &&
                        s.type !== 'aspecto_negativo_idade' &&
                        s.type !== 'aspecto_positivo_experiencia' &&
                        s.type !== 'atributo_penalidade'
                    ).length > 0 && (
                        <>
                          <p className="text-xs text-gray-400 mb-2">
                            Catálogo ainda não implementado pra esse tipo — só o placeholder por enquanto.
                          </p>
                          <div className="space-y-2">
                            {pendingConsequences
                              .filter(
                                (slot) =>
                                  slot.type !== 'aspecto_negativo_grave' &&
                                  slot.type !== 'trauma' &&
                                  slot.type !== 'aspecto_negativo_idade' &&
                                  slot.type !== 'aspecto_positivo_experiencia' &&
                                  slot.type !== 'atributo_penalidade'
                              ).map((slot, i) => (
                                <div key={i} className="border rounded p-2">
                                  <div className="flex items-center justify-between">
                                    <span className="font-medium">
                                      {CONSEQUENCE_TYPE_LABELS[slot.type] ?? slot.type}
                                    </span>
                                    <span className="text-xs text-gray-400">×{slot.count}</span>
                                  </div>
                                  <p className="text-xs text-gray-500 mt-1">{slot.description}</p>
                                  <button
                                    disabled
                                    className="mt-2 text-xs px-2 py-1 rounded border opacity-40 cursor-not-allowed"
                                  >
                                    Selecionar (catálogo em breve)
                                  </button>
                                </div>
                              ))}
                          </div>
                        </>
                      )}
                  </div>
                )}
              </>
            )}


          </section>
        )}
        {activeModalPackage && (
          <BackgroundModal
            packageId={activeModalPackage.packageId}
            purchaseNumber={
              character.purchasedBackgrounds
                .slice(0, activeModalPackage.instanceIndex + 1)
                .filter((p) => p.packageId === activeModalPackage.packageId).length
            }
            initialAllocations={character.purchasedBackgrounds[activeModalPackage.instanceIndex]?.allocations}
            initialAttributeId={character.purchasedBackgrounds[activeModalPackage.instanceIndex]?.attributeId}
            initialChosenSkills={character.purchasedBackgrounds[activeModalPackage.instanceIndex]?.chosenSkills}
            onConfirm={handleConfirmBackground}
            onClose={handleCloseModal}
          />
        )}
        {bulkDistributeOpen && (
          <UnifiedDistributionModal
            pendingEntries={character.purchasedBackgrounds
              .map((entry, instanceIndex) => ({ entry, instanceIndex }))
              .filter(({ entry }) => Object.keys(entry.allocations).length === 0 && entry.packageId !== 'interesses').map(({ instanceIndex, entry }) => ({ instanceIndex, packageId: entry.packageId }))}
            onConfirmAll={handleConfirmBulkDistribution}
            onClose={() => setBulkDistributeOpen(false)}
          />
        )}
        {/* Step 4: Aspectos (catálogo real + Sorte) */}
        {currentStep === 'aspects' && (
          <AspectsStep
            character={character}
            setCharacter={setCharacter}
            lifeStageId={character.lifeStageId}
            remainingLuck={remainingLuck}
          />
        )}

        {/* Step 5: Habilidades */}
        {currentStep === 'customSkills' && (
          <section>
            <h2 className="text-xl font-semibold mb-2">Habilidades do Personagem</h2>
            <p className="text-sm text-gray-500 mb-2">
              Manobras e especializações técnicas ativas baseadas em Perícias.
            </p>
            <p className="text-xs text-gray-500 mb-4">
              Cada Habilidade comprada custa d6+6 de Sanidade Máxima (mesmo desgaste de um pacote extra).
              Sanidade Máxima atual: <strong><FlashValue value={maxSanity} /></strong>
            </p>

            <div className="mb-6">
              <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
                <h3 className="font-medium">Habilidades</h3>
                <div className="flex gap-2">
                  <button onClick={() => setAbilityModalOpen(true)} className="text-xs px-3 py-1.5 rounded border bg-gray-50">
                    + Do Catálogo
                  </button>
                  <button onClick={() => setModelModalOpen(true)} className="text-xs px-3 py-1.5 rounded border bg-gray-50">
                    + A partir de Modelo
                  </button>
                  <button onClick={handleCreateBlankAbility} className="text-xs px-3 py-1.5 rounded border bg-gray-50">
                    + Criar do Zero
                  </button>
                </div>
              </div>

              {character.selectedAbilities.length === 0 ? (
                <p className="text-sm text-gray-400">Nenhuma habilidade adicionada.</p>
              ) : (
                <div className="space-y-3">
                  {character.selectedAbilities.map((a) => (
                    <AbilityFields
                      key={a.instanceId}
                      ability={a}
                      showContext
                      onChange={(updater) => handleUpdateAbility(a.instanceId, updater)}
                      onRemove={() => handleRemoveAbility(a.instanceId)}
                    />
                  ))}
                </div>
              )}
            </div>

            {abilityModalOpen && (
              <AbilityCatalogModal onSelect={handleSelectAbilityFromCatalog} onClose={() => setAbilityModalOpen(false)} />
            )}
            {modelModalOpen && (
              <AbilityCatalogModal
                onSelect={handleSelectAbilityFromCatalog}
                onClose={() => setModelModalOpen(false)}
                filterCategory="modelo"
                title="Criar a partir de um Modelo"
              />
            )}

            {character.customSkills.map((sk, index) => (
              <div key={index} className="border rounded p-3 mb-3 bg-white space-y-2 text-sm">
                <input
                  placeholder="Nome da Habilidade (ex: Corte de Machado)"
                  className="w-full border rounded px-2 py-1 font-medium"
                  value={sk.name}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCharacter((c) => {
                      const updated = [...c.customSkills];
                      updated[index].name = val;
                      return { ...c, customSkills: updated };
                    });
                  }}
                />
                <div className="grid grid-cols-3 gap-2">
                  <select
                    className="border rounded px-2 py-1"
                    value={sk.cost}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCharacter((c) => {
                        const updated = [...c.customSkills];
                        updated[index].cost = val;
                        return { ...c, customSkills: updated };
                      });
                    }}
                  >
                    <option value="1_vigor">1 de Vigor</option>
                    <option value="2_vigor">2 de Vigor</option>
                    <option value="1_sanidade">1 de Sanidade</option>
                    <option value="reacao">Reação</option>
                  </select>

                  <select
                    className="border rounded px-2 py-1"
                    value={sk.effectType}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCharacter((c) => {
                        const updated = [...c.customSkills];
                        updated[index].effectType = val;
                        return { ...c, customSkills: updated };
                      });
                    }}
                  >
                    <option value="facilitar">Facilitar Cenário</option>
                    <option value="tempo">Fazer Mais Rápido</option>
                    <option value="rendimento">Aumentar Resultado</option>
                    <option value="falha">Salvar em Falha</option>
                  </select>

                  <input
                    placeholder="Perícia (ex: Armas Brancas)"
                    className="border rounded px-2 py-1"
                    value={sk.skillId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCharacter((c) => {
                        const updated = [...c.customSkills];
                        updated[index].skillId = val;
                        return { ...c, customSkills: updated };
                      });
                    }}
                  />
                </div>
                <textarea
                  placeholder="Descrição da interpretação / motivo da habilidade..."
                  className="w-full border rounded px-2 py-1 text-xs"
                  rows={2}
                  value={sk.narrative}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCharacter((c) => {
                      const updated = [...c.customSkills];
                      updated[index].narrative = val;
                      return { ...c, customSkills: updated };
                    });
                  }}
                />
              </div>
            ))}

            <button onClick={handleAddCustomSkill} className="px-3 py-2 rounded bg-gray-200 text-sm hover:bg-gray-300">
              + Adicionar Habilidade
            </button>
          </section>
        )}

        {/* Step 6: Ocupação */}
        {currentStep === 'occupation' && (
          <section>
            <h2 className="text-xl font-semibold mb-4">Ocupação</h2>
            <label className="block text-sm mb-1">Categoria Primária (+5 Perícias / +2 Atributo)</label>
            <select
              className="w-full border rounded px-3 py-2 mb-3 text-sm"
              value={character.occupation.primaryId ?? ''}
              onChange={(e) =>
                setCharacter((c) => ({
                  ...c,
                  occupation: { ...c.occupation, primaryId: e.target.value || null },
                }))
              }
            >
              <option value="">Selecione...</option>
              {listSelectableOccupations().map((occ) => (
                <option key={occ.id} value={occ.id}>
                  {occ.label}
                </option>
              ))}
            </select>

            <label className="block text-sm mb-1">Categoria Secundária (+3 Perícias / +1 Atributo Livre)</label>
            <select
              className="w-full border rounded px-3 py-2 mb-3 text-sm"
              value={character.occupation.secondaryId ?? ''}
              onChange={(e) =>
                setCharacter((c) => ({
                  ...c,
                  occupation: { ...c.occupation, secondaryId: e.target.value || null },
                }))
              }
            >
              <option value="">Selecione...</option>
              {listSelectableOccupations().map((occ) => (
                <option key={occ.id} value={occ.id}>
                  {occ.label}
                </option>
              ))}
            </select>

            <label className="block text-sm mb-1">Atributo Livre (bônus da Secundária)</label>
            <select
              className="w-full border rounded px-3 py-2 text-sm"
              value={character.occupation.freeAttribute ?? ''}
              onChange={(e) =>
                setCharacter((c) => ({
                  ...c,
                  occupation: { ...c.occupation, freeAttribute: e.target.value || null },
                }))
              }
            >
              <option value="">Selecione...</option>
              {Object.entries(ATTRIBUTES).map(([id, attr]) => (
                <option key={id} value={id}>
                  {attr.label}
                </option>
              ))}
            </select>
          </section>
        )}

        {/* Step 7: Classe & Caminho (só Agente) */}
        {currentStep === 'classPath' && (
          <section>
            <h2 className="text-xl font-semibold mb-2">Classe & Caminho</h2>
            <p className="text-sm text-gray-500 mb-4">Exclusivo para Agentes da ACE.</p>

            {/* Classe */}
            <label className="block text-sm mb-1">Classe</label>
            <div className="grid grid-cols-1 gap-2 mb-4">
              {Object.values(CLASSES).map((cls) => (
                <button
                  key={cls.id}
                  onClick={() =>
                    setCharacter((c) => ({
                      ...c,
                      classPath: {
                        classId: cls.id,
                        archetypeId: null,
                        weaponChoiceSkillId: null,
                        caminhoId: c.classPath.caminhoId,
                      },
                    }))
                  }
                  className={`text-left border rounded p-3 ${character.classPath.classId === cls.id ? 'border-gray-900 bg-gray-50' : 'hover:bg-gray-50'
                    }`}
                >
                  <div className="font-medium">{cls.label}</div>
                  <div className="text-xs text-gray-400 italic">
                    {cls.description || '(descrição a definir)'}
                  </div>
                </button>
              ))}
            </div>

            {/* Escolha de perícia condicional (só Lutador, por enquanto) */}
            {character.classPath.classId &&
              CLASSES[character.classPath.classId].classBonus.skillChoice && (
                <div className="mb-4">
                  <label className="block text-sm mb-1">
                    Perícia do bônus de Classe (escolha 1)
                  </label>
                  <select
                    className="w-full border rounded px-3 py-2 text-sm"
                    value={character.classPath.weaponChoiceSkillId ?? ''}
                    onChange={(e) =>
                      setCharacter((c) => ({
                        ...c,
                        classPath: { ...c.classPath, weaponChoiceSkillId: e.target.value || null },
                      }))
                    }
                  >
                    <option value="">Selecione...</option>
                    {CLASSES[character.classPath.classId].classBonus.skillChoice.options.map(
                      (skillId) => (
                        <option key={skillId} value={skillId}>
                          {SKILLS[skillId]?.label ?? skillId}
                        </option>
                      )
                    )}
                  </select>
                </div>
              )}

            {/* Arquétipo */}
            {character.classPath.classId && (
              <>
                <label className="block text-sm mb-1">Arquétipo</label>
                <div className="grid grid-cols-1 gap-2 mb-4">
                  {getArchetypesForClass(character.classPath.classId).map((arch) => (
                    <button
                      key={arch.id}
                      onClick={() =>
                        setCharacter((c) => ({
                          ...c,
                          classPath: { ...c.classPath, archetypeId: arch.id },
                        }))
                      }
                      className={`text-left border rounded p-3 ${character.classPath.archetypeId === arch.id
                        ? 'border-gray-900 bg-gray-50'
                        : 'hover:bg-gray-50'
                        }`}
                    >
                      <div className="font-medium">{arch.label}</div>
                      <div className="text-xs text-gray-400 italic">
                        {arch.description || '(descrição a definir)'}
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}
            {character.classPath.archetypeId && ARCHETYPE_BONUSES[character.classPath.archetypeId] && (
              <div className="border rounded p-3 mb-4 bg-gray-50">
                <div className="font-medium text-sm mb-1">
                  Bônus Fixo: {ARCHETYPE_BONUSES[character.classPath.archetypeId].name}
                </div>
                <p className="text-xs text-gray-600">{ARCHETYPE_BONUSES[character.classPath.archetypeId].description}</p>
              </div>
            )}

            {character.classPath.archetypeId && (
              <div className="mb-4">
                <label className="block text-sm mb-2">Habilidade de Assinatura (escolha 1 das 3)</label>
                <div className="space-y-2">
                  {getSignatureAbilitiesForArchetype(character.classPath.archetypeId).map((ability) => {
                    const alreadyAdded = character.selectedAbilities.some((a) => a.abilityId === ability.id);
                    return (
                      <div key={ability.id} className="border rounded p-3">
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-sm">{ability.name}</span>
                          {alreadyAdded ? (
                            <span className="text-xs text-green-600">✓ Adicionada</span>
                          ) : (
                            <button
                              onClick={() => handleSelectAbilityFromCatalog(ability)}
                              className="text-xs px-2 py-1 rounded border"
                            >
                              Escolher
                            </button>
                          )}
                        </div>
                        <p className="text-xs text-gray-500 mt-1">{ability.effect.description}</p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Caminho */}
            <label className="block text-sm mb-1">Caminho</label>
            <div className="grid grid-cols-1 gap-2">
              {Object.values(CAMINHOS).map((caminho) => (
                <button
                  key={caminho.id}
                  onClick={() =>
                    setCharacter((c) => ({
                      ...c,
                      classPath: { ...c.classPath, caminhoId: caminho.id },
                    }))
                  }
                  className={`text-left border rounded p-3 ${character.classPath.caminhoId === caminho.id
                    ? 'border-gray-900 bg-gray-50'
                    : 'hover:bg-gray-50'
                    }`}
                >
                  <div className="font-medium">{caminho.label}</div>
                  <div className="text-xs text-gray-400 italic mb-1">
                    {caminho.description || '(descrição a definir)'}
                  </div>
                  <div className="text-xs text-gray-500">{caminho.vantagem}</div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Step: Estilo de Luta (só aparece se tiver pontos de Combate) */}
        {currentStep === 'fightingStyle' && (
          <section>
            <h2 className="text-xl font-semibold mb-2">Estilo de Luta</h2>
            <p className="text-sm text-gray-500 mb-4">
              Todo personagem tem um Estilo — mesmo zerado. Use um modelo pronto pra preencher rápido,
              ou distribua manualmente.
            </p>

            <div className="mb-4 text-sm border rounded p-3 bg-gray-50">
              Pontos totais: <strong>{totalFightingStylePoints}</strong> (nível {finalSkillTotals.combate || 0} em Combate
              {character.classPath.archetypeId === ARTISTA_MARCIAL_ARCHETYPE_ID && ', dobrado por Artista Marcial'})
              {' · '}Investidos: <strong>{totalInvestedStylePoints}</strong>
              {' · '}Restantes:{' '}
              <strong className={remainingStylePoints < 0 ? 'text-red-600' : ''}>{remainingStylePoints}</strong>
              {remainingStylePoints < 0 && (
                <span className="text-red-600"> — reduza os pontos investidos, passou do limite.</span>
              )}
            </div>

            {totalFightingStylePoints === 0 && (
              <p className="text-xs text-gray-400 mb-4">
                Sem pontos de Combate, o Estilo existe como estrutura (pode nomear e criar), mas não há pontos
                pra investir em Eixos, Postura ou Passivas ainda — cresce se a perícia Combate for treinada depois.
              </p>
            )}

            <button onClick={handleAddBlankStyle} className="text-xs px-3 py-1.5 rounded border bg-gray-50 mb-4">
              + Adicionar Estilo em Branco
            </button>

            <div className="space-y-4">
              {character.fightingStyles.map((style) => {
                const invested = calculateStyleInvestedPoints(style);
                const passiveBudget = calculatePassiveWeightBudget(style);
                const passiveValidation = validateStylePassives(style, style.passives);
                const isActive = character.activeFightingStyleId === style.id;
                const effects = calculateStyleEffects(style, {
                  physicalDamage,
                  constituicaoLevel: finalSkillTotals.constituicao || 0,
                  prontidaoLevel: finalSkillTotals.prontidao || 0,
                });
                const ofensivaLevel = getPostureLevel(style.postura.ofensiva);
                const defensivaLevel = getPostureLevel(style.postura.defensiva);
                const signatureBudget = calculateSignatureMoveBudget(style);
                const signatureValidation = validateSignatureMoves(style);
                return (
                  <div key={style.id} className="border rounded p-3 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <input
                        className="font-medium text-sm border-b border-transparent hover:border-gray-300 focus:border-gray-900 outline-none flex-1"
                        placeholder="Nome do Estilo (ex: Boxe)"
                        value={style.name}
                        onChange={(e) => handleSetStyleName(style.id, e.target.value)}
                      />
                      <select
                        className="text-xs border rounded px-2 py-1"
                        value=""
                        onChange={(e) => {
                          const entry = getReadyMadeStyles().find((s) => s.id === e.target.value);
                          if (entry) handleApplyCatalogToStyle(style.id, entry);
                          e.target.value = '';
                        }}
                      >
                        <option value="">Aplicar modelo do catálogo...</option>
                        {getReadyMadeStyles().map((s) => (
                          <option key={s.id} value={s.id}>{s.name} ({s.pointsRequired} pts)</option>
                        ))}
                      </select>
                      <button
                        onClick={() => setCharacter((c) => ({ ...c, activeFightingStyleId: isActive ? null : style.id }))}
                        className={`text-xs px-2 py-1 rounded border ${isActive ? 'bg-gray-900 text-white' : ''}`}
                      >
                        {isActive ? '✓ Ativo' : 'Ativar'}
                      </button>
                      {character.fightingStyles.length > 1 && (
                        <button onClick={() => handleRemoveStyle(style.id)} className="text-xs text-red-500 underline">
                          Remover
                        </button>
                      )}
                    </div>

                    <div className="text-xs text-gray-400">Investido neste Estilo: <strong>{invested}</strong> pontos</div>

                    {/* Eixos */}
                    <div>
                      <div className="text-xs font-medium text-gray-500 mb-1">Eixos</div>
                      <div className="grid grid-cols-2 gap-2">
                        {Object.entries(FIGHTING_STYLE_AXES).map(([axisId, axis]) => (
                          <div key={axisId} className="flex items-center justify-between text-xs">
                            <span title={axis.description}>{axis.label}</span>
                            <input
                              type="number"
                              min={0}
                              className="w-16 border rounded px-2 py-1"
                              value={style.eixos[axisId]}
                              onChange={(e) => handleSetAxisPoints(style.id, axisId, Number(e.target.value) || 0)}
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Painel de Efeitos concretos */}
                    <div className="bg-gray-50 border rounded p-2 text-xs text-gray-600 space-y-1">
                      <div><strong>Potência ({effects.potencia.points}):</strong> {effects.potencia.baseDamage}{effects.potencia.bonusDie ? ` ${effects.potencia.bonusDie}` : ''}</div>
                      <div><strong>Robustez ({effects.robustez.points}):</strong> Teste Reativo contra Atordoamento = {effects.robustez.testeReativo}</div>
                      <div><strong>Agilidade ({effects.agilidade.points}):</strong> {effects.agilidade.freeReactionsPerTurn} Reação(ões) gratuita(s) por turno</div>
                      <div><strong>Distância ({effects.distancia.points}):</strong> {effects.distancia.usosPerScene} uso(s) de reposicionamento por cena</div>
                      <div><strong>Controle ({effects.controle.points}):</strong> {effects.controle.bonusDie ?? 'sem bônus'} no Teste Oposto de Manobra</div>
                    </div>

                    {/* Postura */}
                    <div>
                      <div className="text-xs font-medium text-gray-500 mb-1">
                        Postura (Nível 1 = 1 ponto · Nível 2 = 3 pontos no total)
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="flex items-center justify-between text-xs">
                          <span>Ofensiva (Nível {ofensivaLevel})</span>
                          <input
                            type="number" min={0}
                            className="w-16 border rounded px-2 py-1"
                            value={style.postura.ofensiva}
                            onChange={(e) => handleSetPosturePoints(style.id, 'ofensiva', Number(e.target.value) || 0)}
                          />
                        </div>
                        <div className="flex items-center justify-between text-xs">
                          <span>Defensiva (Nível {defensivaLevel})</span>
                          <input
                            type="number" min={0}
                            className="w-16 border rounded px-2 py-1"
                            value={style.postura.defensiva}
                            onChange={(e) => handleSetPosturePoints(style.id, 'defensiva', Number(e.target.value) || 0)}
                          />
                        </div>
                      </div>
                      {effects.postura.ofensiva.description && (
                        <p className="text-xs text-gray-500 mt-1">Ofensiva: {effects.postura.ofensiva.description}</p>
                      )}
                      {effects.postura.defensiva.description && (
                        <p className="text-xs text-gray-500 mt-1">
                          Defensiva: {effects.postura.defensiva.description} (dado atual: {effects.postura.defensiva.prontidaoDie})
                        </p>
                      )}
                                                {[style.postura.ofensiva, style.postura.defensiva].some((p) => p === 2 || p > 3) && (
                            <p className="text-xs text-amber-600 mt-1">
                              ⚠ Postura: 1 ponto dá o Nível 1 e 3 pontos dão o Nível 2. Pontos fora desses valores não somam efeito.
                            </p>
                          )}
                    </div>
                    {/* Passivas — múltiplos Efeitos por passiva, Escopo obrigatório */}
                    <div>
                      <div className="text-xs font-medium text-gray-500 mb-1">
                        Passiva (orçamento de peso: {passiveBudget} — 1 a cada {PASSIVE_POINTS_PER_UNLOCK} pontos investidos)
                      </div>

                      <div className="flex flex-wrap gap-1 mb-2">
                        <button
                          onClick={() => handleAddBlankPassive(style.id)}
                          className="text-xs px-2 py-1 rounded border bg-gray-50"
                        >
                          + Passiva do Zero
                        </button>
                        <select
                          className="text-xs border rounded px-2 py-1"
                          value=""
                          onChange={(e) => {
                            const model = FIGHTING_STYLE_PASSIVE_MODELS.find((m) => m.id === e.target.value);
                            if (model) handleAddPassiveFromModel(style.id, model);
                            e.target.value = '';
                          }}
                        >
                          <option value="">+ Passiva de Modelo...</option>
                          {FIGHTING_STYLE_PASSIVE_MODELS.map((m) => (
                            <option key={m.id} value={m.id}>{m.name}</option>
                          ))}
                        </select>
                        <select
                          className="text-xs border rounded px-2 py-1"
                          value=""
                          onChange={(e) => {
                            if (e.target.value) handleAddStylePassiveFromPreset(style.id, e.target.value);
                            e.target.value = '';
                          }}
                        >
                          <option value="">+ Passiva pronta...</option>
                          {STYLE_PASSIVE_PRESETS.map((p) => (
                            <option key={p.id} value={p.id}>{p.name} ({p.category})</option>
                          ))}
                        </select>
                      </div>

                      {style.passives.length === 0 ? (
                        <p className="text-xs text-gray-400">Nenhuma Passiva adicionada.</p>
                      ) : (
                        <div className="space-y-3">
                          {style.passives.map((p) => (
                            <div key={p.instanceId} className="border-l-2 border-gray-200 pl-2">
                              <div className="flex items-center justify-between mb-1">
                                <span className="text-xs text-gray-500">Peso {p.weight}</span>
                                <button
                                  onClick={() => handleRemovePassive(style.id, p.instanceId)}
                                  className="text-xs text-red-500 underline"
                                >
                                  Remover
                                </button>
                              </div>

                              <div className="flex flex-wrap gap-1 mb-2">
                                {Object.entries(EFFECT_DEFINITIONS)
                                  .filter(([name]) => !EXCLUDED_PASSIVE_EFFECTS.includes(name))
                                  .map(([name, def]) => {
                                    const selected = p.names.includes(name);
                                    return (
                                      <button
                                        key={name} type="button"
                                        onClick={() => handleTogglePassiveEffectName(style.id, p.instanceId, name)}
                                        className={`px-2 py-1 rounded border text-xs ${selected ? 'bg-gray-900 text-white' : 'hover:bg-gray-50'}`}
                                      >
                                        {name} ({def.weight})
                                      </button>
                                    );
                                  })}
                              </div>

                              {p.names.length > 0 && (
                                <div className="bg-gray-50 border rounded p-2 text-xs text-gray-500 space-y-1 mb-2">
                                  {p.names.map((n) => (
                                    <div key={n}><strong>{n}:</strong> {EFFECT_DEFINITIONS[n].description}</div>
                                  ))}
                                </div>
                              )}

                              <label className="block text-xs text-gray-500 mb-1">Categoria (obrigatória)</label>
                              <select
                                className={`w-full border rounded px-2 py-1 text-xs mb-2 ${!p.category ? 'border-red-400' : ''}`}
                                value={p.category ?? ''}
                                onChange={(e) => handleSetPassiveCategory(style.id, p.instanceId, e.target.value || null)}
                              >
                                <option value="">Selecione...</option>
                                {PASSIVE_CATEGORIES.map((cat) => (
                                  <option key={cat} value={cat}>{cat}</option>
                                ))}
                              </select>

                              <label className="flex items-center gap-2 text-xs text-gray-500 mb-1">
                                <input
                                  type="checkbox"
                                  checked={!!p.conditional}
                                  onChange={() => handleTogglePassiveConditional(style.id, p.instanceId)}
                                />
                                Condicional (reduz o peso em 1, mínimo 1 — torna a Passiva mais específica)
                              </label>
                              {p.conditional && (
                                <input
                                  className="w-full border rounded px-2 py-1 text-xs mb-2"
                                  placeholder='ex: "só em chutes giratórios"'
                                  value={p.conditional.description}
                                  onChange={(e) => handleSetPassiveConditionalDescription(style.id, p.instanceId, e.target.value)}
                                />
                              )}

                              <label className="block text-xs text-gray-500 mb-1">Descrição (opcional)</label>
                              <textarea
                                className="w-full border rounded px-2 py-1 text-xs"
                                rows={2}
                                placeholder="Descreva na prática o que essa passiva faz"
                                value={p.description}
                                onChange={(e) => handleSetPassiveDescription(style.id, p.instanceId, e.target.value)}
                              />
                            </div>
                          ))}
                        </div>
                      )}

                      {!passiveValidation.valid && (
                        <p className="text-xs text-red-600 mt-2">
                          ⚠ {passiveValidation.anyMissingNames && 'Toda Passiva precisa de ao menos 1 Efeito selecionado. '}
                          {passiveValidation.anyMissingCategory && 'Toda Passiva precisa de uma Categoria selecionada. '}
                          {(passiveValidation.totalWeight > passiveValidation.budget) && `Peso total (${passiveValidation.totalWeight}) passou do orçamento (${passiveValidation.budget}). `}
                          {passiveValidation.anyInvalidEffect && 'Alguma Passiva usa Reverter ou Multiplicar, que não valem em Passiva.'}
                        </p>
                      )}
                      {/* Golpes de Assinatura — 1 a cada 2 pontos investidos */}
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <div className="text-xs font-medium text-gray-500">
                            Golpes de Assinatura ({signatureValidation.count}/{signatureBudget} — 1 a cada 2 pontos investidos)
                          </div>
                          <button
                            onClick={() => handleAddSignatureMove(style.id)}
                            disabled={signatureValidation.count >= signatureBudget}
                            className="text-xs px-2 py-1 rounded border bg-gray-50 disabled:opacity-40"
                          >
                            + Novo Golpe
                          </button>
                        </div>
                        <p className="text-xs text-gray-400 mb-2">
                          Habilidade de combate criada com os mesmos passos de qualquer Habilidade; só vale enquanto o Estilo estiver ativo.
                        </p>
                        <select
                          className="text-xs border rounded px-2 py-1 mb-2"
                          value=""
                          disabled={signatureValidation.count >= signatureBudget}
                          onChange={(e) => {
                            if (e.target.value) handleAddSignatureMoveFromPreset(style.id, e.target.value);
                            e.target.value = '';
                          }}
                        >
                          <option value="">+ Golpe pronto...</option>
                          {SIGNATURE_MOVE_PRESETS.map((p) => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                          ))}
                        </select>
                        <div className="space-y-2">
                          {(style.signatureMoves ?? []).map((m) => (
                            <AbilityFields
                              key={m.instanceId}
                              ability={m}
                              triggerPlaceholder="ex: logo após acertar um golpe"
                              onChange={(updater) => handleUpdateSignatureMove(style.id, m.instanceId, updater)}
                              onRemove={() => handleRemoveSignatureMove(style.id, m.instanceId)}
                            />
                          ))}
                        </div>
                        {(signatureValidation.anyMissingName || signatureValidation.anyMissingEffect) && (
                          <p className="text-xs text-red-600 mt-2">⚠ Todo Golpe precisa de nome e de ao menos 1 Efeito.</p>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
        {currentStep === 'inventory' && (
          <InventoryStep character={character} setCharacter={setCharacter} physicalDamage={physicalDamage} cargaInfo={cargaInfo} />
        )}
                {currentStep === 'masterGrants' && (
          <MasterGrantsStep character={character} setCharacter={setCharacter} physicalDamage={physicalDamage} />
        )}
        {/* Step: Validar (somente leitura) */}
        {currentStep === 'review' && (() => {
          const activeStyle = character.fightingStyles.find((s) => s.id === character.activeFightingStyleId);
          const skillDice = (level) => (level > 0 ? SKILL_LEVEL_TO_DICE[Math.min(level, 9)] : 'd00');
          const armorItems = (character.inventory ?? []).filter((i) => i.armor);
          const identityRows = [
            ['Nome', character.name || '(sem nome)'],
            ['Papel', character.role],
            ['Conceito', character.concept],
            ['Fase da Vida', lifeStage?.label],
            ['Gênero', character.gender],
            ['Sexualidade', character.sexuality],
            ['Religião', character.religion],
            ['Estado Civil', character.maritalStatus],
            ['Altura', character.height],
            ['Peso', character.weightKg ? `${character.weightKg} kg` : ''],
            ['Aparência', character.appearance],
            ['Curiosidades', character.curiosities],
          ];
          const allAspects = [
            ...character.aspects.mandatoryIds.map((id) => ({ id, list: NEGATIVE_ASPECTS, tag: 'obrigatório' })),
            ...character.aspects.chosenPositiveIds.map((id) => ({ id, list: POSITIVE_ASPECTS, tag: 'positivo' })),
            ...character.aspects.chosenNegativeIds.map((id) => ({ id, list: NEGATIVE_ASPECTS, tag: 'negativo' })),
            ...character.aspects.excessNegativeIds.map((id) => ({ id, list: NEGATIVE_ASPECTS, tag: 'grave' })),
          ];
          return (
            <section>
              <h2 className="text-xl font-semibold mb-1">Validar Ficha</h2>
              <p className="text-xs text-gray-500 mb-4">
                Visão geral somente leitura. Para salvar ou exportar, use o passo seguinte (Salvar & Exportar).
              </p>

              <div className="space-y-5 text-sm">
                {/* Identidade / Corpo */}
                <div>
                  <div className="font-medium mb-1">Identidade e Corpo</div>
                  <div className="space-y-0.5">
                    {identityRows.map(([label, value]) => (
                      <div key={label}>
                        <span className="text-gray-500">{label}:</span>{' '}
                        <span className={label === 'Papel' ? 'capitalize' : ''}>{value || '—'}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Atributos */}
                <div>
                  <div className="font-medium mb-1">Atributos</div>
                  <div className="grid grid-cols-2 gap-x-4">
                    {Object.keys(ATTRIBUTES).map((id) => (
                      <div key={id} className="flex justify-between">
                        <span>{ATTRIBUTES[id].label}</span>
                        <strong>{finalAttributeTotals[id] ?? 0}</strong>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Perícias */}
                <div>
                  <div className="font-medium mb-1">Perícias</div>
                  {groupSkillsByCategory(Object.keys(SKILLS)).map((group) => (
                    <div key={group.categoryId} className="mb-2">
                      <div className="text-xs font-semibold text-gray-400 uppercase">{group.label}</div>
                      {group.skills.map((skillId) => {
                        const level = finalSkillTotals[skillId] || 0;
                        const bonus = skillResultBonuses[skillId];
                        const tier = getSkillTier(getSkillDieMaxValue(level));
                        return (
                          <div key={skillId} className={level === 0 && !bonus ? 'text-gray-400' : ''}>
                            {SKILLS[skillId]?.label ?? skillId}: {skillDice(level)}
                            {bonus ? ` (+${bonus})` : ''}
                            <span className="text-xs text-gray-400"> · {tier.label}</span>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>

                {/* Defesas */}
                <div>
                  <div className="font-medium mb-1">Defesas</div>
                  <div>
                    Física (Teste Reativo de Constituição):{' '}
                    {formatPhysicalDefense(finalSkillTotals.constituicao || 0, activeStyle)}
                    {skillResultBonuses.constituicao ? ` (+${skillResultBonuses.constituicao})` : ''}
                  </div>
                  {[['Mental', DEFENSE_SKILLS.mental], ['Social', DEFENSE_SKILLS.social]].map(([label, skillIds]) => (
                    <div key={label}>
                      {label}:{' '}
                      {skillIds
                        .map((skillId) => {
                          const bonus = skillResultBonuses[skillId];
                          return `${SKILLS[skillId]?.label ?? skillId} ${skillDice(finalSkillTotals[skillId] || 0)}${bonus ? ` (+${bonus})` : ''}`;
                        })
                        .join(' · ')}
                    </div>
                  ))}
                  <div>
                    Armaduras:{' '}
                    {armorItems.length === 0
                      ? '—'
                      : armorItems
                        .map((i) => `${i.name || 'Armadura'} — Vigor ${i.armor.vigorCurrent}/${i.armor.vigorMax} (Limiar ${Math.ceil(i.armor.vigorMax / 2)})`)
                        .join('; ')}
                  </div>
                </div>

                {/* Status */}
                <div>
                  <div className="font-medium mb-1">Status</div>
                  <div>
                    Vigor Máx: <strong>{massAdjustedVigor.value}</strong>
                    {massAdjustedVigor.note && <span className="text-amber-600 text-xs"> ({massAdjustedVigor.note})</span>}
                  </div>
                  <div>
                    Dano Físico: <strong>{formatPhysicalDamage(physicalDamage)}</strong>
                    {physicalDamage?.note && <span className="text-amber-600 text-xs"> ({physicalDamage.note})</span>}
                  </div>
                  <div>
                    Sanidade Máx: <strong>{maxSanity}</strong>
                    {isBroken && <span className="text-red-600 text-xs"> — À Beira da Loucura (Sanidade travada em 1)</span>}
                  </div>
                  <div>Sorte Restante: <strong>{remainingLuck}</strong></div>
                </div>

                {/* Massa / Carga / Movimento */}
                {(massInfo || cargaInfo || movementInfo) && (
                  <div>
                    <div className="font-medium mb-1">Massa, Carga e Movimento</div>
                    {massInfo && (
                      <div className="mb-2">
                        <div>Categoria de Massa: <strong>{massInfo.real.label}</strong></div>
                        <div className="text-xs text-gray-500 mt-1">
                          <strong>Dano:</strong> {massInfo.damage.category.damageEffect}
                          {massInfo.damage.wasDegraded && <span className="text-amber-600"> (rebaixado por Força baixa)</span>}
                          {massInfo.damage.wasBoostedByArchetype && <span className="text-green-600"> (elevado por bônus de Arquétipo)</span>}
                        </div>
                        <div className="text-xs text-gray-500">
                          <strong>Vigor:</strong> {massInfo.vigor.category.vigorEffect}
                          {massInfo.vigor.wasDegraded && <span className="text-amber-600"> (rebaixado por Constituição baixa)</span>}
                          {massInfo.vigor.wasBoostedByArchetype && <span className="text-green-600"> (elevado por bônus de Arquétipo)</span>}
                        </div>
                        <div className="text-xs text-gray-500">
                          <strong>Stamina:</strong> {massInfo.stamina.category.staminaEffect}
                          {massInfo.stamina.wasElevatedByWeakness && <span className="text-amber-600"> (elevado por Resistência baixa)</span>}
                          {massInfo.stamina.wasReducedByArchetype && <span className="text-green-600"> (reduzido por bônus de Arquétipo)</span>}
                        </div>
                        <div className="text-xs text-gray-500 mt-1"><strong>Vantagem:</strong> {massInfo.real.advantage}</div>
                        <div className="text-xs text-gray-500"><strong>Desvantagem:</strong> {massInfo.real.disadvantage}</div>
                      </div>
                    )}
                    {cargaInfo && (
                      <div className="mb-2 text-xs text-gray-500">
                        <strong>Carga (Força):</strong> Confortável: até {cargaInfo.comfortable.maxKg}kg (Carga {cargaInfo.comfortable.cargaLevel}) ·{' '}
                        Pesada: até {cargaInfo.heavy.maxKg}kg (Carga {cargaInfo.heavy.cargaLevel}) ·{' '}
                        Extrema: até {cargaInfo.extreme.maxKg}kg (Carga {cargaInfo.extreme.cargaLevel})
                        {cargaInfo.wasShifted && (
                          <span className="text-green-600">
                            {' '}(deslocado {cargaInfo.shiftDirection === 'up' ? 'pra cima' : 'pra baixo'} pela Força — lê como {cargaInfo.effectiveCategory.label})
                          </span>
                        )}
                      </div>
                    )}
                    {movementInfo && (
                      <div className="text-xs text-gray-500">
                        <strong>Movimento:</strong> {movementInfo.value} pontos
                        {movementInfo.massCategoryLabel && ` (Atletismo + Mod. de Massa: ${movementInfo.massCategoryLabel})`}
                        {movementInfo.andar && (
                          <>
                            {' '}· Andar: {movementInfo.andar.points} pts ({movementInfo.andar.metersPerTurn}m/turno, {movementInfo.andar.kmh} km/h)
                            {' '}· Correr: {movementInfo.correr.points} pts ({movementInfo.correr.metersPerTurn}m/turno, {movementInfo.correr.kmh} km/h)
                            {' '}· Sprint: {movementInfo.sprint.points} pts ({movementInfo.sprint.metersPerTurn}m/turno, {movementInfo.sprint.kmh} km/h)
                          </>
                        )}
                        {movementInfo.note && <span className="text-amber-600"> — {movementInfo.note}</span>}
                      </div>
                    )}
                  </div>
                )}

                {/* Aspectos */}
                <div>
                  <div className="font-medium mb-1">Aspectos</div>
                  {allAspects.length === 0 ? (
                    <p className="text-gray-400">Nenhum aspecto selecionado ainda.</p>
                  ) : (
                    allAspects.map(({ id, list, tag }) => (
                      <div key={`${tag}-${id}`}>{list.find((x) => x.id === id)?.label ?? id} ({tag})</div>
                    ))
                  )}
                </div>

                {/* Traumas */}
                <div>
                  <div className="font-medium mb-1">Traumas (Fobia/Mania)</div>
                  {character.traumaIds.length === 0 ? (
                    <p className="text-gray-400">Nenhum trauma selecionado ainda.</p>
                  ) : (
                    character.traumaIds.map((id) => <div key={id}>{TRAUMAS.find((x) => x.id === id)?.label ?? id}</div>)
                  )}
                </div>

                {/* Classe & Caminho */}
                {isAgent && (
                  <div>
                    <div className="font-medium mb-1">Classe & Caminho</div>
                    <div>
                      Classe: {CLASSES[character.classPath.classId]?.label ?? '—'}
                      {character.classPath.classId &&
                        CLASSES[character.classPath.classId].classBonus.skillChoice && (
                          <> ({SKILLS[character.classPath.weaponChoiceSkillId]?.label ?? 'perícia não escolhida'})</>
                        )}
                    </div>
                    <div>
                      Arquétipo:{' '}
                      {getArchetypesForClass(character.classPath.classId).find((a) => a.id === character.classPath.archetypeId)?.label ?? '—'}
                    </div>
                    <div>Caminho: {CAMINHOS[character.classPath.caminhoId]?.label ?? '—'}</div>
                    {classBonuses.notes.map((note, i) => (
                      <div key={i} className="text-xs text-gray-500 mt-1">{note}</div>
                    ))}
                    {character.classPath.archetypeId && ARCHETYPE_BONUSES[character.classPath.archetypeId] && (
                      <div className="text-xs text-gray-500 mt-1">
                        <strong>Bônus do Arquétipo ({ARCHETYPE_BONUSES[character.classPath.archetypeId].name}):</strong>{' '}
                        {ARCHETYPE_BONUSES[character.classPath.archetypeId].description}
                      </div>
                    )}
                  </div>
                )}

                {/* Estilo de Luta ativo */}
                <div>
                  <div className="font-medium mb-1">Estilo de Luta ativo</div>
                  {!activeStyle ? (
                    <p className="text-gray-400">Nenhum Estilo de Luta ativo.</p>
                  ) : (() => {
                    const effects = calculateStyleEffects(activeStyle, {
                      physicalDamage,
                      constituicaoLevel: finalSkillTotals.constituicao || 0,
                      prontidaoLevel: finalSkillTotals.prontidao || 0,
                    });
                    return (
                      <div className="text-xs">
                        <strong>{activeStyle.name || '(sem nome)'}</strong> — {calculateStyleInvestedPoints(activeStyle)} pontos investidos
                        <div className="text-gray-500 mt-1">
                          Potência: {effects.potencia.baseDamage}{effects.potencia.bonusDie ? ` ${effects.potencia.bonusDie}` : ''} ·{' '}
                          Robustez: {effects.robustez.testeReativo} ·{' '}
                          Agilidade: {effects.agilidade.freeReactionsPerTurn} Reação(ões) grátis/turno ·{' '}
                          Distância: {effects.distancia.usosPerScene} uso(s)/cena ·{' '}
                          Controle: {effects.controle.bonusDie ?? 'sem bônus'}
                        </div>
                        {effects.postura.ofensiva.level > 0 && (
                          <div className="text-gray-500">Postura Ofensiva Nível {effects.postura.ofensiva.level}: {effects.postura.ofensiva.description}</div>
                        )}
                        {effects.postura.defensiva.level > 0 && (
                          <div className="text-gray-500">Postura Defensiva Nível {effects.postura.defensiva.level}: {effects.postura.defensiva.description} (dado atual: {effects.postura.defensiva.prontidaoDie})</div>
                        )}
                        {activeStyle.passives.map((p) => (
                          <div key={p.instanceId} className="text-gray-500">
                            Passiva ({p.names.join(' + ')}, {p.category ?? '(sem categoria)'}{p.conditional ? ` — ${p.conditional.description}` : ''}): {p.description || '(sem descrição)'}
                          </div>
                        ))}
                        {(activeStyle.signatureMoves ?? []).map((m) => (
                          <div key={m.instanceId} className="text-gray-500">
                            Golpe de Assinatura ({m.name || 'sem nome'}): {m.trigger.type}{m.trigger.detail ? ` (${m.trigger.detail})` : ''} · {m.cost.form} → {m.effect.names.join(' + ')}: {m.effect.description || '(sem descrição)'}
                            {m.conditional && ` (Condicional: ${m.conditional.description})`}
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>

                {/* Habilidades */}
                <div>
                  <div className="font-medium mb-1">Habilidades</div>
                  {character.selectedAbilities.length === 0 && character.customSkills.length === 0 ? (
                    <p className="text-gray-400">Nenhuma habilidade adicionada.</p>
                  ) : (
                    <>
                      {character.selectedAbilities.map((a) => (
                        <div key={a.instanceId} className="text-xs border-b py-1">
                          <strong>{a.name}{a.contextText ? ` [${a.contextText}]` : ''}</strong> — {a.trigger.type}{a.trigger.detail ? ` (${a.trigger.detail})` : ''} · {a.cost.form} → {a.effect.description}
                          {a.conditional && ` (Condicional: ${a.conditional.description})`}
                        </div>
                      ))}
                      {character.customSkills.map((sk, idx) => (
                        <div key={idx} className="text-xs border-b py-1">
                          <strong>{sk.name || 'Sem nome'}</strong> ({sk.skillId}) — Custo: {sk.cost} | Efeito: {sk.effectType}
                        </div>
                      ))}
                    </>
                  )}
                </div>

                {/* Inventário */}
                <div>
                  <div className="font-medium mb-1">Inventário</div>
                  {(character.inventory ?? []).length === 0 ? (
                    <p className="text-gray-400">Nenhum item adicionado.</p>
                  ) : (
                    (character.inventory ?? []).map((item) => {
                      const entry = item.catalogId ? ARSENAL_BY_ID[item.catalogId] : null;
                      return (
                        <div key={item.instanceId} className="text-xs border-b py-1">
                          <strong>{item.name || entry?.name || '(sem nome)'}</strong>{item.quantity > 1 ? ` x${item.quantity}` : ''}
                          {entry && ` — ${formatArsenalSummary(entry, physicalDamage)}`}
                          {item.notes && ` — ${item.notes}`}
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Concessões do Mestre */}
                {character.masterMode?.enabled && (() => {
                  const b = getScaleBudget(character.masterMode);
                  return (
                    <div>
                      <div className="font-medium mb-1">Concessões do Mestre</div>
                      <div className="text-xs text-gray-500">
                        Escala Geral {b.general} · Modificadores {b.spent}/{b.total} ·{' '}
                        {Object.keys(character.masterMode.skillScales ?? {}).length} Perícia(s) com Escala ·{' '}
                        {Object.keys(character.masterMode.categoryScales ?? {}).length} categoria(s) com Escala 0/−1 ·{' '}
                        {(character.masterMode.naturalPassives ?? []).length} Passiva(s) Natural(is) ·{' '}
                        {(character.masterMode.naturalWeapons ?? []).length} Arma(s) Natural(is)
                      </div>
                    </div>
                  );
                })()}
              </div>
            </section>
          );
        })()}

        {/* Step Final: Salvar & Exportar */}
        {currentStep === 'export' && (
          <section>
            <h2 className="text-xl font-semibold mb-1">Salvar & Exportar</h2>
            <p className="text-xs text-gray-500 mb-4">
              Grave a ficha no banco e gere os arquivos. Para conferir a ficha antes, volte ao passo Validar.
            </p>

            <div className="space-y-6">
              {/* Salvar */}
              <div>
                <div className="font-medium text-sm mb-2">Salvar no banco</div>
                <p className={`text-xs mb-2 ${isDirty ? 'text-amber-600' : 'text-gray-500'}`}>
                  {isDirty ? '● Há alterações que ainda não foram salvas.' : '✓ Nenhuma alteração pendente desde o último salvamento.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={handleSaveCharacter}
                    disabled={pendingAction !== null}
                    className="px-4 py-2 rounded bg-gray-900 text-white text-sm disabled:opacity-50"
                  >
                    Salvar Ficha
                  </button>
                  <button onClick={handleCheckDb} className="px-3 py-2 rounded border text-xs">
                    Conferir no banco
                  </button>
                  <button onClick={handleReloadFromDb} className="px-3 py-2 rounded border text-xs">
                    Descartar rascunho deste aparelho e recarregar
                  </button>
                </div>
                {pendingAction === 'save' && <p className="text-xs text-gray-600 mt-2">Salvando...</p>}
                {saveSuccess && <p className="text-xs text-green-600 mt-2">Ficha salva com sucesso.</p>}
                {saveError && <p className="text-xs text-red-500 mt-2">{saveError}</p>}
                {dbCheck && <p className="text-xs text-gray-600 mt-2">{dbCheck}</p>}
              </div>

              {/* Exportar */}
              <div>
                <div className="font-medium text-sm mb-2">Exportar</div>
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => setPhysicalParamsOpen(true)} className="px-4 py-2 rounded border text-sm">
                    Ver Parâmetros Físicos (Markdown)
                  </button>
                  <button
                    onClick={handleDownloadTxt}
                    disabled={pendingAction !== null}
                    className="px-4 py-2 rounded border text-sm disabled:opacity-50"
                  >
                    Baixar Ficha (.txt)
                  </button>
                  <button
                    onClick={handleExportPdf}
                    disabled={pendingAction !== null}
                    className="px-4 py-2 rounded border text-sm disabled:opacity-50"
                  >
                    Gerar PDF (.pdf)
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Botões de Navegação */}
        <div className="flex justify-between items-center mt-8 pt-4 border-t max-w-2xl gap-3 pb-6 md:pb-0">          <button onClick={goBack} disabled={stepIndex === 0} className="text-sm px-4 py-2 rounded border disabled:opacity-30">
          Voltar
        </button>
          <button
            onClick={goNext}
            disabled={stepIndex === STEPS.length - 1}
            className="text-sm px-4 py-2 rounded bg-gray-900 text-white disabled:opacity-30"
          >
            Avançar
          </button>
        </div>
      </main>

      <BureaucraticLoader isOpen={pendingAction !== null} onComplete={handleLoaderComplete} />
      {physicalParamsOpen && (
        <PhysicalParametersModal
          sheet={{ character, finalSkillTotals, finalAttributeTotals }}
          onClose={() => setPhysicalParamsOpen(false)}
        />
      )}
    </div>
  );
}
