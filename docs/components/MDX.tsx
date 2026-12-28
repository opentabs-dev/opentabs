'use client';

import { MDXContent } from '@content-collections/mdx/react';
import { Tab, TabGroup, TabList, TabPanel, TabPanels } from '@headlessui/react';
import Image from 'next/image';
import Link from 'next/link';
import type React from 'react';
import type { AnchorHTMLAttributes, HTMLAttributes } from 'react';
import { Alert, Badge, Card, Text } from '@/components/retroui';
import { cn } from '@/lib/utils';
import { AgentSetup } from './AgentSetup';
import { CodeBlock } from './CodeBlock';
import { CliCommand } from './ComponentInstall';
import {
  ArchitectureIllustration,
  ConfigDirectory,
  ErrorCategories,
  HowItWorks,
  LifecycleSequence,
  MonorepoStructure,
  PluginStructure,
  ProgressFlow,
} from './illustrations';
import { Table } from './retroui/Table';

const docComponents = {
  h1: (props: HTMLAttributes<HTMLHeadingElement>) => (
    <Text as="h1" className="mt-10 mb-4 scroll-mt-20 [&:first-child]:mt-0" {...props} />
  ),
  h2: (props: HTMLAttributes<HTMLHeadingElement>) => (
    <Text as="h2" className="mt-10 mb-6 scroll-mt-20 border-b pb-1 [&:first-child]:mt-0" {...props} />
  ),
  h3: (props: HTMLAttributes<HTMLHeadingElement>) => (
    <Text as="h3" className="mt-8 mb-3 scroll-mt-20 [&:first-child]:mt-0" {...props} />
  ),
  h4: (props: HTMLAttributes<HTMLHeadingElement>) => (
    <Text as="h4" className="mt-6 mb-2 scroll-mt-20 [&:first-child]:mt-0" {...props} />
  ),
  h5: (props: HTMLAttributes<HTMLHeadingElement>) => (
    <Text as="h5" className="mt-4 mb-1 scroll-mt-20 [&:first-child]:mt-0" {...props} />
  ),
  h6: (props: HTMLAttributes<HTMLHeadingElement>) => (
    <Text as="h6" className="mt-4 mb-1 scroll-mt-20 [&:first-child]:mt-0" {...props} />
  ),
  p: (props: HTMLAttributes<HTMLParagraphElement>) => <Text className="mb-4 leading-relaxed" {...props} />,
  ul: (props: HTMLAttributes<HTMLUListElement>) => <ul className="mb-4 ml-6 list-disc space-y-1.5" {...props} />,
  ol: (props: HTMLAttributes<HTMLOListElement>) => <ol className="mb-4 ml-6 list-decimal space-y-1.5" {...props} />,
  li: ({ className, ...props }: HTMLAttributes<HTMLLIElement>) => (
    <li className={cn('leading-relaxed [&>p]:mb-2 [&>p:last-child]:mb-0', className)} {...props} />
  ),
  blockquote: (props: HTMLAttributes<HTMLQuoteElement>) => (
    <blockquote className="border-primary text-muted-foreground my-6 border-l-4 pl-4 italic" {...props} />
  ),
  hr: (props: HTMLAttributes<HTMLHRElement>) => <hr className="border-border my-8 border-t-2" {...props} />,
  // alt is passed through from MDX image syntax and spread via ...props
  img: ({ alt = '', ...props }: HTMLAttributes<HTMLImageElement> & { alt?: string }) => (
    <img alt={alt} className="mx-auto my-8 w-full max-w-[600px]" {...props} />
  ),
  a: (props: AnchorHTMLAttributes<HTMLAnchorElement>) => {
    const { href, target, rel, children, ...rest } = props;
    if (!href) return <span {...rest}>{children}</span>;
    const isExternal = href.startsWith('http');
    return isExternal ? (
      <a
        href={href}
        target={target ?? '_blank'}
        rel={rel ?? 'noopener noreferrer'}
        className="hover:decoration-primary underline underline-offset-4"
        {...rest}>
        {children}
      </a>
    ) : (
      <Link href={href} className="hover:decoration-primary underline underline-offset-4" {...rest}>
        {children}
      </Link>
    );
  },
  pre: CodeBlock,
  code: ({ className, children, ...props }: React.HTMLAttributes<HTMLElement>) => {
    // Skip inline-code styling for code elements inside code blocks.
    // Block code is identified by: (1) data-language/data-theme from rehype-pretty-code,
    // or (2) children containing newlines (language-less code blocks).
    const isBlock =
      'data-language' in props || 'data-theme' in props || (typeof children === 'string' && children.includes('\n'));

    if (isBlock) {
      return (
        <code className={className} {...props}>
          {children}
        </code>
      );
    }

    return (
      <code
        className={cn(
          'border-border/30 bg-inline-code-bg text-inline-code-fg relative rounded-(--radius) border px-1.5 py-0.5 font-mono text-sm',
          className,
        )}
        {...props}>
        {children}
      </code>
    );
  },
  TabGroup,
  TabList,
  Tab,
  TabPanels,
  TabPanel,
  Table,
  Link,
  Badge,
  Image,
  Card,
  Alert,
  AgentSetup: () => (
    <div className="my-6">
      <AgentSetup />
    </div>
  ),
  CliCommand,
  ArchitectureIllustration,
  ConfigDirectory,
  ErrorCategories,
  HowItWorks,
  LifecycleSequence,
  MonorepoStructure,
  PluginStructure,
  ProgressFlow,
};

export default function MDX({ code }: { code: string }) {
  return <MDXContent code={code} components={docComponents} />;
}
