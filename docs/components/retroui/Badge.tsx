import type { VariantProps } from 'class-variance-authority';
import { cva } from 'class-variance-authority';
import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

const badgeVariants = cva('inline-flex items-center rounded-(--radius) font-semibold', {
  variants: {
    variant: {
      default: 'bg-muted text-muted-foreground',
      outline: 'outline-foreground text-foreground outline-2',
      solid: 'bg-foreground text-background',
      surface: 'bg-primary text-primary-foreground outline-2',
    },
    size: {
      sm: 'px-2 py-1 text-xs',
      md: 'px-2.5 py-1.5 text-sm',
      lg: 'px-3 py-2 text-base',
    },
  },
  defaultVariants: {
    variant: 'default',
    size: 'md',
  },
});

interface BadgeProps extends HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export const Badge = ({ children, size = 'md', variant = 'default', className = '', ...props }: BadgeProps) => (
  <span className={cn(badgeVariants({ variant, size }), className)} {...props}>
    {children}
  </span>
);
