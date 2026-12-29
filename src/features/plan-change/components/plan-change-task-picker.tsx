"use client";

import { useState } from "react";
import { ChevronsUpDown } from "lucide-react";
import type { PlanChangeTaskDto } from "@/applications/plan-change/plan-change-dto";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { FormControl } from "@/components/ui/form";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/utils/utils";

type PlanChangeTaskPickerProps = {
  tasks: PlanChangeTaskDto[];
  selectedTask: PlanChangeTaskDto | undefined;
  /** 着手済みのタスクを選べないようにする（基準は変えられないため） */
  disablesStarted: boolean;
  onSelect: (task: PlanChangeTaskDto) => void;
};

/**
 * タスクNo・タスク名・工程で絞り込める、対象のタスクの選択（FormField の中で使う）。
 * バッファの取り崩しで作ったタスクは、取り崩しの取り消しで扱うため選べない
 */
export function PlanChangeTaskPicker({ tasks, selectedTask, disablesStarted, onSelect }: PlanChangeTaskPickerProps) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <FormControl>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={isOpen}
            className={cn("w-full justify-between font-normal", !selectedTask && "text-muted-foreground")}
          >
            <span className="truncate">
              {selectedTask ? `${selectedTask.taskNo} ${selectedTask.name}` : "タスクを選択"}
            </span>
            <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </FormControl>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-80 p-0" align="start">
        <Command>
          <CommandInput placeholder="タスクNo・タスク名・工程で検索" />
          <CommandList>
            <CommandEmpty>選べるタスクがありません。</CommandEmpty>
            <CommandGroup>
              {tasks.map((task) => (
                <CommandItem
                  key={task.taskId}
                  value={`${task.taskNo} ${task.name} ${task.phaseName ?? ""}`}
                  disabled={task.isDrawnDown || (disablesStarted && task.isStarted)}
                  onSelect={() => {
                    onSelect(task);
                    setIsOpen(false);
                  }}
                >
                  <span className="truncate">{`${task.taskNo} ${task.name}`}</span>
                  <span className="ml-auto shrink-0 pl-2 text-xs text-muted-foreground">
                    {[task.phaseName, task.isStarted && "着手済み", task.isDrawnDown && "取り崩しで作成"].filter(Boolean).join("・")}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
