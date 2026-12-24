import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const alertVariants = cva(
  'relative flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm leading-relaxed overflow-wrap-anywhere',
  {
    variants: {
      variant: {
        default: 'border-border bg-card text-foreground',
        warning: 'border-[var(--warning-border)] bg-[var(--warning-soft)] text-[var(--warning)]',
        destructive: 'border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)]',
        info: 'border-[var(--info-border)] bg-[var(--info-soft)] text-primary',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
)

function Alert({ className, variant, ...props }: React.ComponentProps<'div'> & VariantProps<typeof alertVariants>) {
  return <div role="alert" data-slot="alert" className={cn(alertVariants({ variant }), className)} {...props} />
}

const Separator = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<'div'> & {
    orientation?: 'horizontal' | 'vertical'
    decorative?: boolean
  }
>(({ className, orientation = 'horizontal', decorative = true, ...props }, ref) => (
  <div
    ref={ref}
    role={decorative ? 'none' : 'separator'}
    aria-orientation={orientation}
    data-slot="separator"
    className={cn('shrink-0 bg-border', orientation === 'horizontal' ? 'h-px w-full' : 'h-full w-px', className)}
    {...props}
  />
))
Separator.displayName = 'Separator'

export { Alert, Separator }
