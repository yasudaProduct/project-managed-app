"use client";

import { useState, type ComponentPropsWithoutRef } from "react";
import { ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/utils/utils";
import type { KeyTargetDto } from "@/types/external-import";

type Props = Omit<ComponentPropsWithoutRef<"button">, "value" | "onSelect"> & {
  targets: KeyTargetDto[];
  value: string;
  onSelect: (id: string) => void;
  isLoading?: boolean;
  /** 選ぶものの呼び名（例: 利用者、WBS） */
  noun?: string;
};

/** 対応づける先の選択。名前とIDで絞り込める */
export function KeyTargetPicker({ targets, value, onSelect, isLoading, noun = "利用者", className, ...buttonProps }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const selected = targets.find((target) => target.id === value);

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={isOpen}
          className={cn("w-full justify-between font-normal", !selected && "text-muted-foreground", className)}
          {...buttonProps}
        >
          <span className="truncate">{selected ? `${selected.name}（${selected.id}）` : `${noun}を選ぶ`}</span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-72 p-0" align="start">
        <Command>
          <CommandInput placeholder="名前・IDで検索" />
          <CommandList>
            <CommandEmpty>{isLoading ? "読み込んでいます…" : `該当する${noun}がありません。`}</CommandEmpty>
            <CommandGroup>
              {targets.map((target) => (
                <CommandItem
                  key={target.id}
                  value={`${target.name} ${target.id}`}
                  onSelect={() => {
                    onSelect(target.id);
                    setIsOpen(false);
                  }}
                >
                  <span className="truncate">{target.name}</span>
                  <span className="ml-auto shrink-0 pl-2 font-mono text-xs text-muted-foreground">{target.id}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
