import { Slot } from '@radix-ui/react-slot';
import type { VariantProps } from 'class-variance-authority';
import { cva } from 'class-variance-authority';
import type { ButtonHTMLAttributes } from 'react';
import { forwardRef } from 'react';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'font-head flex cursor-pointer items-center justify-center rounded-(--radius) font-medium outline-hidden transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-60',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground border-border hover:bg-primary-hover border-2 shadow-md transition hover:translate-y-1 hover:shadow active:translate-x-1 active:translate-y-2 active:shadow-none',
        secondary:
          'bg-secondary shadow-primary text-secondary-foreground border-border hover:bg-secondary-hover border-2 shadow-md transition hover:translate-y-1 hover:shadow active:translate-x-1 active:translate-y-2 active:shadow-none',
        outline:
          'border-2 bg-transparent shadow-md transition hover:translate-y-1 hover:shadow active:translate-x-1 active:translate-y-2 active:shadow-none',
        link: 'bg-transparent hover:underline',
        ghost: 'hover:bg-accent bg-transparent',
      },
      size: {
        sm: 'px-3 py-1 text-sm shadow hover:shadow-none',
        md: 'px-4 py-1.5 text-base',
        lg: 'text-md px-6 py-2 lg:px-8 lg:py-3 lg:text-lg',
        icon: 'p-2',
      },
    },
    defaultVariants: {
      size: 'md',
      variant: 'default',
    },
  },
);

interface IButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = forwardRef<HTMLButtonElement, IButtonProps>(
  (
    { children, size = 'md', className = '', variant = 'default', asChild = false, ...props }: IButtonProps,
    forwardedRef,
  ) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp ref={forwardedRef} className={cn(buttonVariants({ variant, size }), className)} {...props}>
        {children}
      </Comp>
    );
  },
);

Button.displayName = 'Button';

export type { IButtonProps };
export { Button, buttonVariants };
