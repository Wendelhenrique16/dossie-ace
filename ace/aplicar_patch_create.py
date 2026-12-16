#!/usr/bin/env python3
"""
Aplica as mudanças no src/pages/CharacterCreate.jsx:
  - separa o passo final em "Validar" (somente leitura) e "Salvar & Exportar"
  - animações da sidebar / troca de passo / Sanidade / sorteios

Uso (na raiz do projeto):
    python aplicar_patch_create.py src/pages/CharacterCreate.jsx

Faz backup em CharacterCreate.jsx.bak e para sem escrever nada se algum
trecho esperado não for encontrado.
"""
import sys, shutil

path = sys.argv[1] if len(sys.argv) > 1 else 'src/pages/CharacterCreate.jsx'
raw = open(path, encoding='utf-8', newline='').read()
crlf = '\r\n' in raw
s = raw.replace('\r\n', '\n')


def replace_once(text, old, new, label):
    n = text.count(old)
    if n != 1:
        sys.exit(f'ERRO: trecho "{label}" encontrado {n}x (esperado 1x). Nada foi alterado.')
    return text.replace(old, new, 1)


# 1) imports ---------------------------------------------------------------
s = replace_once(
    s,
    "import PhysicalParametersModal from '../components/modals/PhysicalParametersModal';",
    "import PhysicalParametersModal from '../components/modals/PhysicalParametersModal';\n"
    "import FlashValue from '../components/FlashValue';\n"
    "import ScrambleText from '../components/ScrambleText';\n"
    "import StepLoadLine from '../components/StepLoadLine';\n"
    "import { formatPhysicalDefense, DEFENSE_SKILLS } from '../logic/characterCalculations';"
    "\nimport { playError } from '../lib/soundEngine';",
    'import PhysicalParametersModal',
)

# 2) passos: Validar + Salvar & Exportar -----------------------------------
s = replace_once(
    s,
    "steps.push({ id: 'review', label: 'Validar & Exportar' });",
    "steps.push(\n      { id: 'review', label: 'Validar' },\n      { id: 'export', label: 'Salvar & Exportar' },\n    );",
    "steps.push review",
)

# 3) sidebar: classe + cursor de bloco no item ativo -----------------------
s = replace_once(
    s,
    "className={`whitespace-nowrap md:whitespace-normal text-left",
    "className={`step-nav-item ${step.id === currentStep ? 'is-active' : ''} whitespace-nowrap md:whitespace-normal text-left",
    'className do botão da sidebar',
)
s = replace_once(
    s,
    "{step.label}",
    "{step.label}\n              {step.id === currentStep && <span className=\"block-cursor\" aria-hidden=\"true\" />}",
    '{step.label}',
)

# 4) main: classe + linha de status ----------------------------------------
s = replace_once(
    s,
    '<main className="flex-1 p-4 md:p-6 max-w-2xl overflow-y-auto">',
    '<main className="step-main flex-1 p-4 md:p-6 max-w-2xl overflow-y-auto">',
    '<main>',
)
s = replace_once(
    s,
    "<StepHelp key={currentStep} stepId={currentStep} />",
    "<StepLoadLine stepKey={currentStep} label={(STEPS[stepIndex]?.label ?? '').replace(/^\\d+\\.\\s*/, '')} />\n"
    "        <StepHelp key={currentStep} stepId={currentStep} />",
    '<StepHelp>',
)

# 5) sorteios: ScrambleText -------------------------------------------------
s = replace_once(
    s,
    "<span>{ATTRIBUTES[attrId]?.label ?? attrId}</span>",
    "<span><ScrambleText text={ATTRIBUTES[attrId]?.label ?? attrId} /></span>",
    'Penalidade de Idade',
)
s = replace_once(
    s,
    "<span>{aspect?.label ?? id}</span>",
    "<span><ScrambleText text={aspect?.label ?? id} /></span>",
    'Aspecto grave',
)
s = replace_once(
    s,
    "{trauma?.label ?? id}",
    "<ScrambleText text={trauma?.label ?? id} />",
    'Trauma',
)

# 5b) Sanidade Máxima com flash (antes de trocar o passo review) -----------
for label in ('Sanidade Máxima Atual: ', 'Sanidade Máxima atual: '):
    s = replace_once(
        s,
        label + '<strong>{maxSanity}</strong>',
        label + '<strong><FlashValue value={maxSanity} /></strong>',
        label.strip(),
    )

# 5c) som de erro ao falhar salvar/exportar ---------------------------------
s = replace_once(
    s,
    "setSaveError(error.message);",
    "setSaveError(error.message);\n        playError();",
    'setSaveError(error.message)',
)
s = replace_once(
    s,
    "setSaveError(`Falha na ação \"${action}\": ${err?.message ?? err}`);",
    "setSaveError(`Falha na ação \"${action}\": ${err?.message ?? err}`);\n      playError();",
    'setSaveError Falha na ação',
)

# 6) Validar + Salvar & Exportar (substitui o passo 'review' inteiro) -------
NEW_REGION = r'''{/* Step: Validar (somente leitura) */}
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

        '''
i0 = s.index('{/* Step Final: Validar */}')
i1 = s.index('{/* Botões de Navegação */}')
if not (0 < i0 < i1):
    sys.exit('ERRO: marcadores do passo review não encontrados. Nada foi alterado.')
s = s[:i0] + NEW_REGION + s[i1:]

shutil.copyfile(path, path + '.bak')
out = s.replace('\n', '\r\n') if crlf else s
open(path, 'w', encoding='utf-8', newline='').write(out)
print('OK: patch aplicado. Backup em', path + '.bak')
