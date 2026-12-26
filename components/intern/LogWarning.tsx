import { Icon } from "@/components/Icon";
import { cn } from "@/lib/utils";

/**
 * DATA-14 (RAINBOW I2/I3): the one amber warning used for intern-log loading problems on every page.
 * role="status" because it arrives with the page, not as a reaction to something the user just did.
 * A <span> (block via flex) so it can also sit inside inline text.
 */
export function LogWarning({
  children,
  className,
  id,
  testId,
}: {
  children: React.ReactNode;
  className?: string;
  id?: string;
  testId?: string;
}) {
  return (
    <span
      role="status"
      id={id}
      data-testid={testId}
      className={cn("flex items-start gap-2 rounded-lg bg-amber-soft px-3 py-2 text-xs text-[#7a5200]", className)}
    >
      <Icon name="AlertTriangle" className="size-4 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </span>
  );
}
