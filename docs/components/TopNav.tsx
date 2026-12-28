'use client';

import { SiDiscord, SiGithub } from '@icons-pack/react-simple-icons';
import { MoonIcon, SunIcon } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { Button } from '@/components/retroui';
import { navConfig } from '@/config/navigation';
import HamburgerMenu from './HamburgerMenu';

const toggleDarkMode = () => {
  const dark = document.documentElement.classList.toggle('dark');
  try {
    localStorage.setItem('darkMode', dark ? 'dark' : 'light');
  } catch {
    // The current page keeps its theme when storage is unavailable.
  }
};

const ThemeIcon = ({ size }: { size: number }) => (
  <>
    <MoonIcon size={size} className="dark:hidden" aria-hidden />
    <SunIcon size={size} className="hidden dark:block" aria-hidden />
  </>
);

export default function TopNav() {
  return (
    <nav className="bg-background sticky top-0 right-0 z-50 w-full border-b-2">
      <div className="container mx-auto max-w-6xl px-2 min-[380px]:px-4 lg:px-0">
        <div className="flex h-16 items-center justify-between">
          {/* Logo Section */}
          <div className="shrink-0">
            <Link
              href="/"
              className="font-head flex items-center gap-1 text-base min-[380px]:gap-2 min-[380px]:text-2xl">
              <Image src="/icon.svg" alt="" className="w-6 min-[380px]:w-9" width={36} height={36} />
              <span className="text-foreground">OpenTabs</span>
            </Link>
          </div>

          {/* Navigation Links */}
          <div className="hidden space-x-4 md:flex">
            {navConfig.topNavItems.map(item => (
              <Link
                key={item.title}
                href={item.href}
                className="decoration-primary underline-offset-2 transition-[text-decoration-color] hover:underline">
                {item.title}
              </Link>
            ))}
          </div>

          <div className="flex items-center lg:hidden">
            <button
              type="button"
              className="grid size-11 place-items-center"
              onClick={toggleDarkMode}
              aria-label="Toggle dark mode">
              <ThemeIcon size={20} />
            </button>
            <Link
              className="grid size-11 place-items-center"
              href="https://discord.gg/vDQDRz6S"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Discord">
              <SiDiscord size={24} />
            </Link>
            <Link
              className="grid size-11 place-items-center"
              href="https://github.com/opentabs-dev/opentabs"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="GitHub">
              <SiGithub size={24} />
            </Link>
            <HamburgerMenu />
          </div>

          <div className="hidden items-center space-x-3 lg:flex">
            <Button asChild variant="secondary" size="icon">
              <Link href="https://discord.gg/vDQDRz6S" target="_blank" rel="noopener noreferrer" aria-label="Discord">
                <SiDiscord size={14} />
              </Link>
            </Button>
            <Button asChild variant="secondary" size="icon">
              <Link
                href="https://github.com/opentabs-dev/opentabs"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="GitHub">
                <SiGithub size={14} />
              </Link>
            </Button>
            <Button variant="secondary" size="icon" onClick={toggleDarkMode} aria-label="Toggle dark mode">
              <ThemeIcon size={14} />
            </Button>
          </div>
        </div>
      </div>
    </nav>
  );
}
