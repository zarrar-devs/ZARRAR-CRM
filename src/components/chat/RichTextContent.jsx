import { useMemo } from 'react';
import { sanitizeRichTextHtml } from '../../lib/chatRichText';

export default function RichTextContent({ content, className = '' }) {
  const html = useMemo(() => sanitizeRichTextHtml(content || ''), [content]);
  if (!html) return null;
  return <div className={`chat-rich-content break-words ${className}`} dangerouslySetInnerHTML={{ __html: html }}/>;
}
