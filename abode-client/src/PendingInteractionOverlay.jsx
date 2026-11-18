// Pending-interaction modal and the prompts used to resolve game choices.
import React, { useState } from 'react';
import { CardTileGrid } from './CardTiles.jsx';

const PendingInteractionOverlay = ({ interaction, role, hand, onReaction, onResolve, onInterrupt, onMulligan, onAbilityAction }) => {
  if (!interaction) return null;

  const isTargetPlayer = interaction.playerId === role;
  const containerStyle = {
    position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.75)', zIndex: 4000,
    display: 'flex', justifyContent: 'center', alignItems: 'center'
  };
  const panelStyle = {
    backgroundColor: 'white', border: '3px solid black', padding: '24px', maxWidth: '80vw',
    maxHeight: '80vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px'
  };

  return (
    <div style={containerStyle}>
      <div style={panelStyle}>
        {isTargetPlayer
          ? renderInteractionPrompt(interaction, {
            hand,
            onReaction,
            onResolve,
            onInterrupt,
            onMulligan,
            onAbilityAction
          })
          : <strong>Waiting for the opponent to respond...</strong>}
      </div>
    </div>
  );
};

const ReactionPrompt = ({ interaction, hand, onReaction, onInterrupt }) => (
  <>
    <h2 style={{ margin: 0 }}>INTERRUPT: {interaction.event}</h2>
    <div>{interaction.passOnly
      ? interaction.moaiAvailable
        ? 'No card can interrupt this play. Mo’ai may activate, or pass.'
        : 'No card can interrupt this play. Pass to let the player continue.'
      : 'Choose an eligible card to activate, or pass.'}</div>
    {interaction.counters.map(counter => (
      <button key={counter.index} onClick={() => onReaction(counter.index)}>
        Activate {counter.name}
      </button>
    ))}
    {(interaction.fieldInterrupts || []).map(card => (
      <button key={`field-interrupt-${card.index}`} onClick={() => onReaction(card.index)}>
        Interrupt with {card.name}
      </button>
    ))}
    {interaction.allowInterruptPlays && hand
      .map((card, index) => card.can_interrupt ? (
        <button key={`interrupt-${card.instance_id}`} onClick={() => onInterrupt(index)}>
          Interrupt with {card.name}
        </button>
      ) : null)}
    {interaction.moaiAvailable && (
      <button onClick={() => onAbilityAction()}>Activate Mo’ai</button>
    )}
    <button onClick={() => onReaction(null)}>Pass</button>
  </>
);

const ResourceChoicePrompt = ({ interaction, onResolve }) => (
  interaction.multiple
    ? <ResourceMultiChoicePrompt interaction={interaction} onResolve={onResolve} />
    : (
      <>
        <h2 style={{ margin: 0 }}>CHOOSE A RESOURCE</h2>
        <div>Choose the resource to gain from {interaction.card.name}.</div>
        {interaction.choices.map(resource => (
          <button key={resource} onClick={() => onResolve({ resource })}>
            Gain {interaction.card.params.amount ?? 1} {resource === 'faith' ? 'Faith' : 'Mana'}
          </button>
        ))}
      </>
    )
);

const ResourceMultiChoicePrompt = ({ interaction, onResolve }) => {
  const [resources, setResources] = useState([]);
  const toggle = resource => setResources(previous => (
    previous.includes(resource)
      ? previous.filter(item => item !== resource)
      : [...previous, resource]
  ));
  return (
    <>
      <h2 style={{ margin: 0 }}>{interaction.card.name}</h2>
      <div>Choose one or more resources to pay 1 each and draw that many cards.</div>
      {interaction.choices.map(resource => (
        <label key={resource}>
          <input type="checkbox" checked={resources.includes(resource)} onChange={() => toggle(resource)} />
          {resource.toUpperCase()}
        </label>
      ))}
      <button disabled={resources.length === 0} onClick={() => onResolve({ resources })}>
        Pay and draw {resources.length}
      </button>
    </>
  );
};

const StatChoicePrompt = ({ interaction, onResolve }) => (
  <>
    <h2 style={{ margin: 0 }}>CHOOSE A STAT</h2>
    <div>Choose a stat to increase by {interaction.amount} with {interaction.card.name}.</div>
    {interaction.choices.map(stat => (
      <button key={stat} onClick={() => onResolve({ stat })}>
        +{interaction.amount} {stat}
      </button>
    ))}
  </>
);

const TreasureAlignmentPrompt = ({ interaction, onResolve }) => (
  <>
    <h2 style={{ margin: 0 }}>CHOOSE ALIGNMENT</h2>
    <div>Choose the alignment represented by {interaction.card.name}.</div>
    {interaction.alignments.map(alignment => (
      <button key={alignment} onClick={() => onResolve({ alignment })}>
        {alignment}
      </button>
    ))}
  </>
);

const HyperSpeedPrompt = ({ onResolve }) => (
  <>
    <h2 style={{ margin: 0 }}>HYPER-SPEED</h2>
    <div>Roll a d20 to try to negate this damage?</div>
    <button onClick={() => onResolve({ choice: 'ROLL' })}>Roll</button>
    <button onClick={() => onResolve({ choice: 'PASS' })}>Take the damage</button>
  </>
);

const CardCostResourcePrompt = ({ interaction, onResolve }) => (
  <>
    <h2 style={{ margin: 0 }}>PAY CARD COST</h2>
    <div>Choose the resource to pay for {interaction.card.name}.</div>
    {interaction.choices.map(resource => (
      <button key={resource} onClick={() => onResolve({ resource })}>
        Pay with {resource === 'faith' ? 'Faith' : 'Mana'}
      </button>
    ))}
  </>
);

const TerraformAndAlignPrompt = ({ interaction, onResolve }) => {
  const alignments = interaction.alignments || [];
  const [alignment, setAlignment] = useState(alignments[0] || '');
  const selectedAlignment = alignments.includes(alignment) ? alignment : alignments[0] || '';

  return (
    <>
      <h2 style={{ margin: 0 }}>ALCHEMICAL TRANSMUTATION</h2>
      <div>Choose an Abode and an Alignment. Your Monster will align with that Alignment.</div>
      <select value={selectedAlignment} onChange={event => setAlignment(event.target.value)}>
        {alignments.map(option => (
          <option
            key={option}
            value={option}
            disabled={interaction.targets.every(target => !target.availableAlignments?.includes(option))}
          >
            {option}
          </option>
        ))}
      </select>
      {interaction.targets.map(target => (
        <button
          key={target.index}
          disabled={!target.availableAlignments?.includes(selectedAlignment)}
          onClick={() => onResolve({ abodeSlot: target.index, alignment: selectedAlignment })}
        >
          Change Abode {target.index + 1} ({target.name}) to {selectedAlignment}
        </button>
      ))}
    </>
  );
};

const ShuffleAndSearchTargetPrompt = ({ interaction, onResolve }) => (
  <>
    <h2 style={{ margin: 0 }}>WISH ON STAR</h2>
    <div>Choose a Star Abode or Star Geomancy to shuffle away.</div>
    {interaction.targets.map(target => (
      <button
        key={`${target.kind}:${target.index}`}
        onClick={() => onResolve({ kind: target.kind, targetIndex: target.index })}
      >
        {target.kind === 'geomancy' ? 'Return' : 'Shuffle'} {target.name} at Abode {target.index + 1}
      </button>
    ))}
  </>
);

const HeartSearchPrompt = ({ interaction, onResolve }) => (
  <>
    <h2 style={{ margin: 0 }}>SEARCH YOUR HEART</h2>
    <div>Choose any card to add to your hand with {interaction.sourceCard.name}.</div>
    <CardTileGrid
      cards={interaction.cards.map(item => ({
        key: item.index,
        card: item.card || { name: item.name },
        value: item.index
      }))}
      minSelectable={1}
      maxSelectable={1}
      onConfirm={selected => onResolve({ cardIndex: selected[0].value })}
      confirmLabel="Choose card"
      resetKey={interaction.type}
    />
  </>
);

const MonsterAbilityPrompt = ({ interaction, onResolve }) => {
  const [terraformAlignment, setTerraformAlignment] = useState('WATER');
  const stats = interaction.stats || [];

  if (interaction.type === 'ICHOR_CHOICE') {
    return (
      <>
        <h2 style={{ margin: 0 }}>ICHOR REVIVAL</h2>
        <div>You have reached 0 Vitality. Use Ichor to revive at {interaction.reviveVitality} Vitality?</div>
        <button onClick={() => onResolve({ useIchor: true })}>Use Ichor</button>
        <button onClick={() => onResolve({ useIchor: false })}>Do not use Ichor</button>
      </>
    );
  }

  if (interaction.type === 'MIMIC_BATTLE_START') {
    return (
      <>
        <h2 style={{ margin: 0 }}>MIMIC TREASURE</h2>
        <div>Optionally search your Heart for one card and set it face down.</div>
        <CardTileGrid
          cards={interaction.cards.map(item => ({
            key: item.index,
            card: item.card || { name: item.name },
            value: item.index
          }))}
          minSelectable={1}
          maxSelectable={1}
          renderFooter={({ selectedCards }) => interaction.fieldSlots.map(fieldSlot => (
            <button
              key={fieldSlot}
              disabled={selectedCards.length !== 1}
              onClick={() => onResolve({ cardIndex: selectedCards[0]?.value, fieldSlot })}
            >
              Set selected card in field zone {fieldSlot + 1}
            </button>
          ))}
        />
        <button onClick={() => onResolve({ skip: true })}>Decline</button>
      </>
    );
  }

  if (interaction.type === 'DJINN_DRAW_CHOICE') {
    return (
      <>
        <h2 style={{ margin: 0 }}>DJINN’S WISH</h2>
        <div>Choose Wish instead of your normal start-of-turn draw, or draw normally.</div>
        <button onClick={() => onResolve({ choice: 'WISH' })}>Use Wish</button>
        <button onClick={() => onResolve({ choice: 'DRAW' })}>Draw normally</button>
      </>
    );
  }

  if (interaction.type === 'DJINN_WISH_CHOICE') {
    return (
      <>
        <h2 style={{ margin: 0 }}>CHOOSE YOUR WISH</h2>
        <div>Select two cards from your Heart, or gain stat increases instead.</div>
        <CardTileGrid
          cards={interaction.cards.map(item => ({
            key: item.index,
            card: item.card || { name: item.name },
            value: item.index
          }))}
          minSelectable={2}
          maxSelectable={2}
          renderFooter={({ selectedCards, canConfirm }) => (
            <>
              <button
                disabled={!interaction.canSearch || !canConfirm}
                onClick={() => onResolve({ choice: 'SEARCH', indices: selectedCards.map(item => item.value) })}
              >
                Search selected cards
              </button>
              <button onClick={() => onResolve({ choice: 'STATS' })}>Gain two +1 stat increases</button>
            </>
          )}
        />
      </>
    );
  }

  if (interaction.type === 'DJINN_STAT_CHOICE'
      || interaction.type === 'MONSTER_STAT_CHOICE'
      || interaction.type === 'WATER_STAT_CHOICE') {
    return (
      <>
        <h2 style={{ margin: 0 }}>CHOOSE A STAT</h2>
        <div>{interaction.type === 'DJINN_STAT_CHOICE'
          ? `Choose a stat for this +1 (${interaction.remaining} choice(s) remaining).`
          : interaction.type === 'WATER_STAT_CHOICE'
            ? interaction.message
          : interaction.message}</div>
        {stats.map(stat => <button key={stat} onClick={() => onResolve({ stat })}>+1 {stat}</button>)}
      </>
    );
  }

  if (interaction.type === 'DEVA_TERRAFORM') {
    return (
      <>
        <h2 style={{ margin: 0 }}>WORLD SHAPER</h2>
        <div>Pay 2 Faith and choose an Abode and its new Alignment.</div>
        <select value={terraformAlignment} onChange={event => setTerraformAlignment(event.target.value)}>
          {interaction.alignments.map(alignment => (
            <option
              key={alignment}
              value={alignment}
              disabled={interaction.targets.every(target => !target.availableAlignments?.includes(alignment))}
            >
              {alignment}
            </option>
          ))}
        </select>
        {interaction.targets.map(target => (
          <button
            key={target.index}
            disabled={!target.availableAlignments?.includes(terraformAlignment)}
            onClick={() => onResolve({ abodeSlot: target.index, alignment: terraformAlignment })}
          >
            Terraform Abode {target.index + 1} ({target.name}) to {terraformAlignment}
          </button>
        ))}
        <button onClick={() => onResolve({ cancel: true })}>Cancel</button>
      </>
    );
  }

  if (interaction.type === 'HORANGI_DISCARD_CHOICE'
      || interaction.type === 'MOAI_DISCARD_CHOICE'
      || interaction.type === 'CARD_FIELD_DISCARD_CHOICE') {
    return (
      <>
        <h2 style={{ margin: 0 }}>
          {interaction.type === 'HORANGI_DISCARD_CHOICE'
            ? 'HUNTING EYES'
            : interaction.type === 'MOAI_DISCARD_CHOICE'
              ? 'SECRETS OF MO’AI'
              : interaction.card?.name || 'DISCARD FROM FIELD'}
        </h2>
        <div>
          {interaction.continuation?.type === 'MANA_BOLT_DAMAGE'
            ? 'Discard one card from either Field or an exposed Geomancy, then deal 1d6 Spell damage to the opponent.'
            : 'Choose one card from either Field or an exposed Geomancy to discard.'}
        </div>
        {interaction.targets.map((target, targetIndex) => (
          <button key={`${target.kind}:${target.playerId}:${target.index}`} onClick={() => onResolve({ targetIndex })}>
            Discard {target.name} ({target.kind === 'geomancy' ? 'Exposed Geomancy' : `Player ${target.playerId.slice(1)}`})
          </button>
        ))}
        {interaction.type !== 'CARD_FIELD_DISCARD_CHOICE' && (
          <button onClick={() => onResolve({ skip: true })}>Cancel</button>
        )}
      </>
    );
  }

  if (interaction.type === 'LADDY_DISCARD_CHOICE') {
    return (
      <>
        <h2 style={{ margin: 0 }}>MONOLITH GUARD</h2>
        <div>Pay 2 Vitality to prevent discarding {interaction.target.name}?</div>
        <button onClick={() => onResolve({ prevent: true })}>Pay 2 Vitality and prevent it</button>
        <button onClick={() => onResolve({ prevent: false })}>Decline</button>
      </>
    );
  }

  if (interaction.type === 'MOAI_SET_CHOICE') {
    return (
      <>
        <h2 style={{ margin: 0 }}>SET FROM RELIQUARY</h2>
        <div>Choose a Reliquary card, then choose an empty Field slot.</div>
        <CardTileGrid
          cards={interaction.cards.map(item => ({
            key: item.index,
            card: item.card || { name: item.name },
            value: item.index
          }))}
          minSelectable={1}
          maxSelectable={1}
          renderFooter={({ selectedCards }) => interaction.fieldSlots.map(fieldSlot => (
            <button
              key={fieldSlot}
              disabled={selectedCards.length !== 1}
              onClick={() => onResolve({ cardIndex: selectedCards[0]?.value, fieldSlot })}
            >
              Set selected card face down in Field slot {fieldSlot + 1}
            </button>
          ))}
        />
      </>
    );
  }

  if (interaction.type === 'SEA_CREATURE_TERRAFORM') {
    return (
      <>
        <h2 style={{ margin: 0 }}>TIDAL RAVE</h2>
        <div>Change an exposed central Abode or Geomancy to Water before the Attack resolves.</div>
        {interaction.targets.map(target => (
          <button key={target.index} onClick={() => onResolve({ abodeSlot: target.index })}>
            Make Abode {target.index + 1} ({target.name}) Water
          </button>
        ))}
      </>
    );
  }

  if (interaction.type === 'MUSHROOMIN_TOXIC_SPORES') {
    return (
      <>
        <h2 style={{ margin: 0 }}>TOXIC SPORES</h2>
        <div>Choose one effect because an Attack targeted Mushroomin.</div>
        {interaction.targets.map((target, targetIndex) => (
          <button key={`${target.kind}:${target.playerId}:${target.index}`} onClick={() => onResolve({ choice: 'DISCARD', targetIndex })}>
            Discard {target.name}
          </button>
        ))}
        <button onClick={() => onResolve({ choice: 'DRAW_PENALTY' })}>Opponent draws 1 fewer card next turn</button>
        <button onClick={() => onResolve({ choice: 'DAMAGE' })}>Deal 1d4 damage to the opponent</button>
      </>
    );
  }

  if (interaction.type === 'GEOGlyph_DISCARD_CHOICE') {
    return (
      <>
        <h2 style={{ margin: 0 }}>GEOGlyph</h2>
        <div>Choose how the next Spell damage instance changes.</div>
        <button onClick={() => onResolve({ choice: 'increase' })}>
          Deal {interaction.amount} more Spell damage
        </button>
        <button onClick={() => onResolve({ choice: 'decrease' })}>
          Deal {interaction.amount} less Spell damage
        </button>
      </>
    );
  }

  if (interaction.type === 'HYPER_SPEED_CHOICE') {
    return (
      <>
        <h2 style={{ margin: 0 }}>HYPER-SPEED</h2>
        <div>Roll a d20 to try to negate this damage?</div>
        <button onClick={() => onResolve({ choice: 'ROLL' })}>Roll</button>
        <button onClick={() => onResolve({ choice: 'PASS' })}>Take the damage</button>
      </>
    );
  }

  return null;
};

const FieldCardActionPrompt = ({ card, canActivate, canAct, onActivate, onDiscard, onClose, show_card_name = true }) => (
  <>
    {show_card_name && !card?.is_face_down && <h2 style={{ margin: 0 }}>{card?.name}</h2>}
    {canActivate && <button disabled={!canAct} onClick={onActivate}>Activate this Tech</button>}
    <button disabled={!canAct} onClick={onDiscard}>Discard to Reliquary</button>
    <button onClick={onClose}>Cancel</button>
  </>
);

const MulliganRollPrompt = ({ interaction, onMulligan }) => (
  <>
    <h2 style={{ margin: 0 }}>MULLIGAN CUBE</h2>
    <div>Reroll one die from your roll/check, or keep the results.</div>
    {interaction.rolls.map((roll, index) => (
      <button key={roll.index} onClick={() => onMulligan(roll.index)}>
        Reroll die {index + 1} (d{roll.sides}): {roll.value}
      </button>
    ))}
    <button onClick={() => onMulligan(null)}>Keep all dice</button>
  </>
);

const ItemStatChoicePrompt = ({ interaction, onResolve }) => (
  <>
    <h2 style={{ margin: 0 }}>{interaction.item.name}</h2>
    <div>Choose a stat to {interaction.type === 'ITEM_LEVEL_UP' ? 'increase' : 'decrease'}.</div>
    {['power', 'resolve', 'speed', 'mana', 'faith', 'maximum_vitality', 'vitality'].map(stat => (
      <button key={stat} onClick={() => onResolve({ stat })}>
        {interaction.type === 'ITEM_LEVEL_UP' ? '+' : '-'}1 {stat.toUpperCase()}
      </button>
    ))}
  </>
);

const MonsterFanPrompt = ({ interaction, onResolve }) => {
  return (
    <>
      <h2 style={{ margin: 0 }}>MONSTER FAN</h2>
      <div>Select any number of River cards to discard.</div>
      <CardTileGrid
        cards={interaction.targets.map(item => ({
          key: item.index,
          card: item.card || { name: item.name },
          value: item.index
        }))}
        minSelectable={0}
        maxSelectable="all"
        onConfirm={selected => onResolve({ indices: selected.map(item => item.value) })}
        confirmLabel="Discard selected cards"
      />
    </>
  );
};

const ItemCardChoicePrompt = ({ interaction, onResolve }) => (
  <>
    <h2 style={{ margin: 0 }}>{interaction.item.name}</h2>
    <div>Choose a Tech card to draft.</div>
    <CardTileGrid
      cards={interaction.targets.map(item => ({
        key: item.index,
        card: item.card || { name: item.name },
        value: item.index
      }))}
      minSelectable={1}
      maxSelectable={1}
      onConfirm={selected => onResolve({ index: selected[0].value })}
      confirmLabel="Draft selected card"
    />
  </>
);

const VariableManaCostPrompt = ({ interaction, onResolve }) => {
  const [amount, setAmount] = useState(0);
  return (
    <>
      <h2 style={{ margin: 0 }}>{interaction.card.name}</h2>
      <label>
        Mana to spend: {amount}
        <input type="range" min="0" max={interaction.maxMana} value={amount} onChange={event => setAmount(Number(event.target.value))} />
      </label>
      <button onClick={() => onResolve({ amount })}>Cast</button>
    </>
  );
};

const ManaBurnStatPrompt = ({ interaction, onResolve }) => (
  <>
    <h2 style={{ margin: 0 }}>MANA BURN</h2>
    <div>Drain up to {interaction.amount} from one opponent stat.</div>
    {interaction.stats.map(stat => (
      <button key={stat} onClick={() => onResolve({ stat })}>
        Drain {stat.toUpperCase()}
      </button>
    ))}
  </>
);

const ExtinguishVitalityPrompt = ({ interaction, onResolve }) => {
  const [amount, setAmount] = useState(1);
  return (
    <>
      <h2 style={{ margin: 0 }}>EXTINGUISH LIFE</h2>
      <div>Sacrifice Vitality to deal half that amount as Spell damage.</div>
      <label>
        Vitality to sacrifice: {amount}
        <input
          type="range"
          min="1"
          max={interaction.maxVitality}
          value={amount}
          onChange={event => setAmount(Number(event.target.value))}
        />
      </label>
      <button onClick={() => onResolve({ amount })}>Cast</button>
    </>
  );
};

const ChoiceEffectPrompt = ({ interaction, onResolve }) => {
  const [choices, setChoices] = useState([]);
  const toggle = choice => setChoices(previous => (
    previous.includes(choice)
      ? previous.filter(item => item !== choice)
      : previous.length < interaction.count ? [...previous, choice] : previous
  ));
  return (
    <>
      <h2 style={{ margin: 0 }}>{interaction.card.name}</h2>
      <div>Choose {interaction.count} different effects.</div>
      {interaction.choices.map(choice => (
        <label key={choice}>
          <input
            type="checkbox"
            checked={choices.includes(choice)}
            onChange={() => toggle(choice)}
          />
          {choice === 'damage' ? 'Deal 2 Spell damage' : choice.toUpperCase()}
        </label>
      ))}
      <button
        disabled={choices.length !== interaction.count}
        onClick={() => onResolve({ choices })}
      >
        Resolve effects
      </button>
    </>
  );
};

const TyphoonAbodePrompt = ({ interaction, onResolve }) => {
  const [slots, setSlots] = useState([]);
  const toggle = index => setSlots(previous => (
    previous.includes(index)
      ? previous.filter(item => item !== index)
      : previous.length < 2 ? [...previous, index] : previous
  ));
  return (
    <>
      <h2 style={{ margin: 0 }}>TYPHOON</h2>
      <div>Choose one or two Abode slots to shuffle.</div>
      {interaction.targets.map(target => (
        <label key={target.index}>
          <input
            type="checkbox"
            checked={slots.includes(target.index)}
            onChange={() => toggle(target.index)}
          />
          Abode {target.index + 1}: {target.name}
        </label>
      ))}
      <button disabled={slots.length < 1} onClick={() => onResolve({ shuffleSlots: slots })}>
        Shuffle selected Abodes
      </button>
    </>
  );
};

const TyphoonDiscardPrompt = ({ interaction, onResolve }) => (
  <>
    <h2 style={{ margin: 0 }}>TYPHOON DISCARD</h2>
    <div>You may discard one card from the Field or an exposed Geomancy.</div>
    {interaction.targets.map((target, targetIndex) => (
      <button key={`${target.kind}:${target.playerId}:${target.index}`} onClick={() => onResolve({ targetIndex })}>
        Discard {target.name}
      </button>
    ))}
    <button onClick={() => onResolve({ skip: true })}>Skip discard</button>
  </>
);

const CounterAttackSearchPrompt = ({ interaction, onResolve }) => (
  <>
    <h2 style={{ margin: 0 }}>COUNTER ATTACK</h2>
    <div>Choose an Attack from your Monster Heart to perform off-turn.</div>
    <CardTileGrid
      cards={interaction.attacks.map(item => ({
        key: item.index,
        card: item.card || { name: item.name, sub_type: 'ATTACK' },
        value: item.index
      }))}
      minSelectable={1}
      maxSelectable={1}
      onConfirm={selected => onResolve({ index: selected[0].value })}
      confirmLabel="Choose Attack"
    />
  </>
);

const TargetSelectionPrompt = ({ interaction, onResolve }) => {
  const [selectedTargets, setSelectedTargets] = useState([]);
  const toggleTarget = (target) => {
    setSelectedTargets(previous => previous.some(item => JSON.stringify(item) === JSON.stringify(target))
      ? previous.filter(item => JSON.stringify(item) !== JSON.stringify(target))
      : [...previous, target]);
  };
  const isSpaceShooter = interaction.type === 'SPACE_SHOOTER_TARGETS';

  return (
    <>
      <h2 style={{ margin: 0 }}>{isSpaceShooter ? 'SPACE SHOOTER' : 'WIND STORM'}</h2>
      <div>{isSpaceShooter
        ? 'Select any number of exposed Star, Moon, or Sun Abodes/Geomancies. Deal 1 Spell damage for each selected slot.'
        : 'Select Field cards and exposed Geomancies to destroy.'}</div>
      {interaction.targets.map(target => (
        <label key={`${target.playerId || 'center'}:${target.index}`}>
          <input type="checkbox" checked={selectedTargets.some(item => JSON.stringify(item) === JSON.stringify(target))} onChange={() => toggleTarget(target)} />
          {target.name}{target.playerId ? ` (${target.playerId})` : ''}
        </label>
      ))}
      <button onClick={() => onResolve(isSpaceShooter
        ? { indices: selectedTargets.map(target => target.index) }
        : { targets: selectedTargets })}>Confirm</button>
    </>
  );
};

const renderInteractionPrompt = (interaction, handlers) => {
  if (interaction.type.startsWith('DJINN_')) {
    return <MonsterAbilityPrompt interaction={interaction} onResolve={handlers.onResolve} />;
  }

  switch (interaction.type) {
    case 'REACTION':
      return (
        <ReactionPrompt
          interaction={interaction}
          hand={handlers.hand}
          onReaction={handlers.onReaction}
          onInterrupt={handlers.onInterrupt}
          onAbilityAction={handlers.onAbilityAction}
        />
      );
    case 'VARIABLE_MANA_COST':
      return <VariableManaCostPrompt interaction={interaction} onResolve={handlers.onResolve} />;
    case 'MANA_BURN_STAT_CHOICE':
      return <ManaBurnStatPrompt interaction={interaction} onResolve={handlers.onResolve} />;
    case 'EXTINGUISH_VITALITY_CHOICE':
      return <ExtinguishVitalityPrompt interaction={interaction} onResolve={handlers.onResolve} />;
    case 'CHOICE_EFFECT':
      return <ChoiceEffectPrompt interaction={interaction} onResolve={handlers.onResolve} />;
    case 'TYPHOON_ABODE_CHOICE':
      return <TyphoonAbodePrompt interaction={interaction} onResolve={handlers.onResolve} />;
    case 'TYPHOON_DISCARD_CHOICE':
      return <TyphoonDiscardPrompt interaction={interaction} onResolve={handlers.onResolve} />;
    case 'RESOURCE_CHOICE':
      return <ResourceChoicePrompt interaction={interaction} onResolve={handlers.onResolve} />;
    case 'STAT_CHOICE':
      return <StatChoicePrompt interaction={interaction} onResolve={handlers.onResolve} />;
    case 'TREASURE_ALIGNMENT_CHOICE':
      return <TreasureAlignmentPrompt interaction={interaction} onResolve={handlers.onResolve} />;
    case 'GEOGlyph_DISCARD_CHOICE':
      return <ChoiceEffectPrompt interaction={{
        ...interaction,
        card: { name: 'Geoglyph' },
        choices: ['increase', 'decrease'],
        count: 1
      }} onResolve={({ choices }) => handlers.onResolve({ choice: choices[0] })} />;
    case 'HYPER_SPEED_CHOICE':
      return <HyperSpeedPrompt interaction={interaction} onResolve={handlers.onResolve} />;
    case 'CARD_COST_RESOURCE_CHOICE':
      return <CardCostResourcePrompt interaction={interaction} onResolve={handlers.onResolve} />;
    case 'TERRAFORM_AND_ALIGN_CHOICE':
      return <TerraformAndAlignPrompt interaction={interaction} onResolve={handlers.onResolve} />;
    case 'SHUFFLE_AND_SEARCH_TARGET':
      return <ShuffleAndSearchTargetPrompt interaction={interaction} onResolve={handlers.onResolve} />;
    case 'HEART_SEARCH_CHOICE':
      return <HeartSearchPrompt interaction={interaction} onResolve={handlers.onResolve} />;
    case 'ADRENALINE_CHOICE':
      return <StatChoicePrompt interaction={interaction} onResolve={handlers.onResolve} />;
    case 'COUNTER_ATTACK_SEARCH':
      return <CounterAttackSearchPrompt interaction={interaction} onResolve={handlers.onResolve} />;
    case 'MULLIGAN_ROLL':
      return <MulliganRollPrompt interaction={interaction} onMulligan={handlers.onMulligan} />;
    case 'ITEM_LEVEL_UP':
    case 'ITEM_LEVEL_DOWN':
      return <ItemStatChoicePrompt interaction={interaction} onResolve={handlers.onResolve} />;
    case 'ITEM_MONSTER_FAN':
      return <MonsterFanPrompt interaction={interaction} onResolve={handlers.onResolve} />;
    case 'ITEM_OFFERING_FRUIT':
    case 'ITEM_LOOKING_GLASS':
      return <ItemCardChoicePrompt interaction={interaction} onResolve={handlers.onResolve} />;
    case 'MIMIC_BATTLE_START':
    case 'ICHOR_CHOICE':
    case 'WATER_STAT_CHOICE':
    case 'MONSTER_STAT_CHOICE':
    case 'DEVA_TERRAFORM':
    case 'HORANGI_DISCARD_CHOICE':
    case 'MOAI_DISCARD_CHOICE':
    case 'CARD_FIELD_DISCARD_CHOICE':
    case 'LADDY_DISCARD_CHOICE':
    case 'MOAI_SET_CHOICE':
    case 'SEA_CREATURE_TERRAFORM':
    case 'MUSHROOMIN_TOXIC_SPORES':
      return <MonsterAbilityPrompt interaction={interaction} onResolve={handlers.onResolve} />;
    default:
      return <TargetSelectionPrompt interaction={interaction} onResolve={handlers.onResolve} />;
  }
};

export { FieldCardActionPrompt };
export default PendingInteractionOverlay;
