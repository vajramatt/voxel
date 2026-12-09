// Copyright 2026 Matthew Williamson. Licensed under the Apache License, Version 2.0.

/** Fades the region name in and out as the biome underneath changes. */
export class RegionHud {
  private el: HTMLElement;
  private current = '';
  private timer: number | undefined;

  constructor(el: HTMLElement) {
    this.el = el;
  }

  show(name: string): void {
    if (name === this.current) return;
    this.current = name;
    window.clearTimeout(this.timer);
    this.el.classList.remove('show');
    this.timer = window.setTimeout(() => {
      this.el.textContent = name;
      this.el.classList.add('show');
    }, 700);
  }
}