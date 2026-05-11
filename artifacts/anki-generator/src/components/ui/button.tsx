import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-all duration-200 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 transform-gpu hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.97]" +
  " hover-elevate active-elevate-2",
  {
    variants: {
      variant: {
        default:
          "bg-gradient-to-b from-primary to-primary/88 text-primary-foreground border border-primary-border " +
          "shadow-[0_2px_0_hsl(var(--primary)/0.45),0_1px_3px_hsl(var(--primary)/0.18)] " +
          "hover:shadow-[0_2px_0_hsl(var(--primary)/0.45),0_3px_10px_hsl(var(--primary)/0.30)] " +
          "active:shadow-[0_1px_0_hsl(var(--primary)/0.35)]",
        destructive:
          "bg-gradient-to-b from-destructive to-destructive/88 text-destructive-foreground border border-destructive-border " +
          "shadow-[0_2px_0_hsl(var(--destructive)/0.4),0_1px_3px_hsl(var(--destructive)/0.15)] " +
          "hover:shadow-[0_2px_0_hsl(var(--destructive)/0.4),0_3px_10px_hsl(var(--destructive)/0.25)]",
        outline:
          "border [border-color:var(--button-outline)] shadow-xs " +
          "hover:shadow-[0_0_0_3px_hsl(var(--primary)/0.08)] " +
          "active:shadow-none",
        secondary:
          "border bg-secondary text-secondary-foreground border border-secondary-border",
        ghost: "border border-transparent",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "min-h-9 px-4 py-2",
        sm: "min-h-8 rounded-md px-3 text-xs",
        lg: "min-h-10 rounded-md px-8",
        icon: "h-9 w-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
