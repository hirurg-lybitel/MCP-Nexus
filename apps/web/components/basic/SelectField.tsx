'use client';

import * as Select from '@radix-ui/react-select';
import { Check, ChevronDown, ChevronUp } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';

interface SelectOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
}

interface SelectFieldProps<T extends string> {
  label: string;
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
}

export default function SelectField<T extends string>({ label, value, options, onChange }: SelectFieldProps<T>) {
  const id = useId();
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const selected = options.find(option => option.value === value);
  // An empty string is a valid field choice. Radix reserves it for its placeholder.
  const itemKey = (key: T) => 'option:' + key;

  return (
    <div className="select-field">
      <label id={id + '-label'} htmlFor={id}>{label}</label>
      <Select.Root value={itemKey(value)} onValueChange={key => {
        const option = options.find(item => itemKey(item.value) === key);
        if (option) onChange(option.value);
      }}>
        <Select.Trigger id={id} ref={setTrigger} className="select-trigger" aria-labelledby={id + '-label'}>
          {selected?.icon}
          <Select.Value asChild><span className="select-text">{selected?.label}</span></Select.Value>
          <Select.Icon asChild><ChevronDown className="select-chevron" size={16} aria-hidden /></Select.Icon>
        </Select.Trigger>
        <Select.Portal container={trigger?.closest('dialog')}>
          <Select.Content className="select-menu" position="popper" sideOffset={5} collisionPadding={8}>
            <Select.ScrollUpButton className="select-scroll"><ChevronUp size={14} aria-hidden /></Select.ScrollUpButton>
            <Select.Viewport className="select-options">
              {options.map(option => (
                <Select.Item key={option.value} value={itemKey(option.value)} textValue={option.label} className="select-option">
                  {option.icon}
                  <Select.ItemText>{option.label}</Select.ItemText>
                  <Select.ItemIndicator className="select-check"><Check size={16} aria-hidden /></Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.Viewport>
            <Select.ScrollDownButton className="select-scroll"><ChevronDown size={14} aria-hidden /></Select.ScrollDownButton>
          </Select.Content>
        </Select.Portal>
      </Select.Root>
    </div>
  );
}
