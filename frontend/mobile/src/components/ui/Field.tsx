// HeroUI Native TextField (Label + Input + Description + FieldError). `error` is shown verbatim
// (API `detail` strings) in the sand "invalid" tone — never red.
import { Description, FieldError, Input, Label, TextField } from 'heroui-native';
import type { TextInputProps } from 'react-native';
import { cn } from './cn';

export type FieldProps = TextInputProps & {
  label: string;
  hint?: string;
  error?: string;
  className?: string;
};

export function Field({ label, hint, error, editable, className, ...input }: FieldProps) {
  const invalid = !!error?.trim();
  return (
    <TextField isInvalid={invalid} isDisabled={editable === false} className={cn('gap-1', className)}>
      <Label>
        <Label.Text className="font-sans-medium text-sm!">{label}</Label.Text>
      </Label>
      {/* web: replace the browser's heavy default focus outline with a cobalt (or sand, when invalid) ring */}
      <Input
        className={cn(
          'font-sans text-base web:focus:outline-2',
          invalid ? 'web:focus:outline-invalid' : 'web:focus:outline-route',
        )}
        autoCapitalize="none"
        editable={editable}
        {...input}
      />

      {hint && !invalid ? <Description className="font-sans">{hint}</Description> : null}
      <FieldError classNames={{ text: 'font-sans' }}>{error}</FieldError>
    </TextField>
  );
}
