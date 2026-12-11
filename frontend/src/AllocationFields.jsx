import { useState } from 'react'
import { Users, Wallet } from 'lucide-react'

export const walletColors = {
  Green: '#138a25', Blue: '#217db6', Orange: '#c84e1a', Purple: '#7743a7', Black: '#292c31'
}

export function WalletTargetFields({ initialTarget, initialColor, targetProps = {}, colorProps = {} }) {
  const [noTarget, setNoTarget] = useState(false)
  const [target, setTarget] = useState(initialTarget || '')
  const [color, setColor] = useState(initialColor || 'Green')
  const selectedColor = colorProps.value || color
  return <>
    <div className="target-fields">
      <label>Budget Target Amount (optional)<input type="number" name="target" min=".01" max="1000000000" step=".01" placeholder="₦0" value={noTarget ? '' : targetProps.value ?? target} onChange={event => { setTarget(event.target.value); targetProps.onChange?.(event) }} disabled={noTarget}/></label>
      <label className="inline-check"><input name="noTarget" type="checkbox" checked={noTarget} onChange={event => setNoTarget(event.target.checked)}/> No Targeted Amount</label>
    </div>
    <label>Account Color<span className="select-swatch"><i aria-hidden="true" style={{ backgroundColor: walletColors[selectedColor] }}/><select name="color" value={selectedColor} onChange={event => { setColor(event.target.value); colorProps.onChange?.(event) }}>{Object.keys(walletColors).map(option => <option key={option}>{option}</option>)}</select></span></label>
  </>
}

export function RuleAllocationFields({ destinations, draft, setDraft, salary }) {
  const selected = destinations.find(item => item.id === draft.destinationId)
  const [type, setType] = useState(() => selected?.type ?? (destinations.some(item => item.type === 'wallet') ? 'wallet' : 'beneficiary'))
  return <>
    <fieldset className="allocation-choice"><legend>Destination Type</legend><div className="form-grid two">
      {[['wallet', 'Move to Wallet', 'Internal budget or savings', Wallet], ['beneficiary', 'Send to Beneficiary', 'Fictional bank payout', Users]].map(([value, title, description, Icon]) => <label key={value}>
        <Icon size={20} aria-hidden="true"/><span><strong>{title}</strong><small>{description}</small></span>
        <input type="radio" name="destinationType" value={value} checked={type === value} onChange={() => { setType(value); setDraft({ ...draft, destinationId: '' }) }}/>
      </label>)}
    </div></fieldset>
    <label>{type === 'wallet' ? 'Select Wallet' : 'Select Beneficiary'}
      <select aria-label="Select Destination" required value={draft.destinationId} onChange={event => setDraft({ ...draft, destinationId: event.target.value })}>
        <option value="">{type === 'wallet' ? 'Choose a wallet' : 'Choose a beneficiary'}</option>{destinations.filter(item => item.type === type).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
    <fieldset className="allocation-choice allocation-method"><legend>Allocation Method &amp; Value</legend><div className="segments">
      {[['fixed', 'Fix Amount (₦)'], ['percentage', 'Percentage (%)']].map(([value, label]) => <button key={value} type="button" aria-pressed={draft.method === value} onClick={() => setDraft({ ...draft, method: value, value: draft.method === value ? draft.value : '' })}>{label}</button>)}
    </div>
    <input aria-label={draft.method === 'fixed' ? 'Fixed Amount (₦)' : 'Percentage (%)'} type="number" required min=".01" step=".01" max={draft.method === 'percentage' ? 100 : Math.max(salary, 1)} placeholder={draft.method === 'fixed' ? 'e.g. ₦30,000' : 'e.g. 10'} value={draft.value} onChange={event => setDraft({ ...draft, value: event.target.value })}/>
    </fieldset>
  </>
}
