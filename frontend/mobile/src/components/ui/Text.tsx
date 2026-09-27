// Type scale. Numeric labels intentionally match the app sans family so distances and times read like
// the rest of the UI instead of a monospaced debug style.
import { Text as RNText, type TextProps as RNTextProps } from 'react-native';
import { text, type TextVariants } from './textVariants';

export { text };

export type TextProps = RNTextProps & TextVariants & { className?: string };

export function Text({ variant, tone, className, ...props }: TextProps) {
  return <RNText className={text({ variant, tone, className })} {...props} />;
}
