import type { VariantProps } from 'class-variance-authority';
import { cva } from 'class-variance-authority';
import type { ElementType, HTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

const textVariants = cva('font-head', {
  variants: {
    as: {
      p: 'font-sans text-base',
      li: 'font-sans text-base',
      a: 'decoration-primary font-sans text-base underline-offset-2 hover:underline',
      h1: 'text-4xl font-bold lg:text-5xl',
      h2: 'text-3xl font-semibold lg:text-4xl',
      h3: 'text-2xl font-medium',
      h4: 'text-xl font-normal',
      h5: 'text-lg font-normal',
      h6: 'text-base font-normal',
    },
  },
  defaultVariants: {
    as: 'p',
  },
});

interface TextProps extends Omit<HTMLAttributes<HTMLElement>, 'className'>, VariantProps<typeof textVariants> {
  className?: string;
}

const Text = (props: TextProps) => {
  const { className, as, ...otherProps } = props;
  const Tag: ElementType = as || 'p';

  return <Tag className={cn(textVariants({ as }), className)} {...otherProps} />;
};

export { Text };
