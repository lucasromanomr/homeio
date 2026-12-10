'use client'

import * as React from 'react'
import { collisionPaddingWithSafeArea } from '@/lib/client/safe-area'
import * as PopoverPrimitive from '@radix-ui/react-popover'

import { cn } from '@/lib/utils'

function Popover({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Root>) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />
}

function PopoverTrigger({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Trigger>) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />
}

function PopoverContent({
  className,
  align = 'center',
  sideOffset = 4,
  collisionPadding,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        data-slot="popover-content"
        align={align}
        sideOffset={sideOffset}
        // Clear of a phone's notch and home indicator (lib/client/safe-area).
        collisionPadding={collisionPadding ?? collisionPaddingWithSafeArea({ top: 0, right: 0, bottom: 0, left: 0 })}
        className={cn(
          'homeio-anim-pop z-[720] w-72 rounded-[22px] border border-glass-edge bg-glass-strong p-4 text-fg shadow-[var(--shadow-float)] outline-hidden backdrop-blur-[30px]',
          className,
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  )
}

function PopoverAnchor({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Anchor>) {
  return <PopoverPrimitive.Anchor data-slot="popover-anchor" {...props} />
}

export { Popover, PopoverTrigger, PopoverContent, PopoverAnchor }
