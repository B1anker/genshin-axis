import * as React from 'react'
import { cn } from '@/lib/utils'

function Table({ className, ...props }) {
  return (
    <div className="relative w-full overflow-x-auto thin-scrollbar rounded-xl border border-border">
      <table
        data-slot="table"
        className={cn('w-full caption-bottom border-collapse text-right text-[13px] whitespace-nowrap', className)}
        {...props}
      />
    </div>
  )
}

function TableHeader({ className, ...props }) {
  return <thead className={cn('bg-muted/80 text-muted-foreground [&_tr]:border-b', className)} {...props} />
}

function TableBody({ className, ...props }) {
  return <tbody className={cn('[&_tr:last-child]:border-0', className)} {...props} />
}

function TableRow({ className, ...props }) {
  return (
    <tr
      className={cn('border-b border-[#eef1f2] transition-colors hover:bg-muted/35', className)}
      {...props}
    />
  )
}

function TableHead({ className, ...props }) {
  return (
    <th
      className={cn('px-3 py-2.5 text-right first:text-left font-medium text-muted-foreground', className)}
      {...props}
    />
  )
}

function TableCell({ className, ...props }) {
  return (
    <td
      className={cn('px-3 py-2.5 text-right first:text-left align-middle', className)}
      {...props}
    />
  )
}

export { Table, TableBody, TableCell, TableHead, TableHeader, TableRow }
