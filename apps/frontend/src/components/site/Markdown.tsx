import { cx } from '@/styles/cva';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

const styles = [
	'text-sm leading-7 text-default [overflow-wrap:anywhere]',
	'[&>*+*]:mt-4 [&_:is(h1,h2,h3,h4,h5,h6)]:text-balance [&_:is(h1,h2,h3,h4,h5,h6)]:font-semibold [&_:is(h1,h2,h3,h4,h5,h6)]:text-highlight',
	'[&_h1]:text-3xl [&_h1]:tracking-tight [&_h2]:mt-8 [&_h2]:text-xl [&_h3]:mt-6 [&_h3]:text-base',
	'[&_a]:text-accent [&_a]:underline [&_a]:underline-offset-4 [&_a:hover]:text-accent-hover [&_strong]:text-highlight',
	'[&_ol]:list-decimal [&_ul]:list-disc [&_:is(ol,ul)]:pl-6 [&_li]:mt-1 [&_.contains-task-list]:list-none [&_.contains-task-list]:pl-0',
	'[&_blockquote]:border-l-2 [&_blockquote]:border-white/20 [&_blockquote]:pl-4 [&_hr]:border-white/10',
	'[&_code]:rounded [&_code]:bg-white/7 [&_code]:px-1 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-card [&_pre]:p-4 [&_pre_code]:bg-transparent [&_pre_code]:p-0',
	'[&_table]:block [&_table]:overflow-x-auto [&_:is(td,th)]:border [&_:is(td,th)]:border-white/10 [&_:is(td,th)]:px-3 [&_:is(td,th)]:py-1 [&_th]:text-left [&_th]:text-highlight',
	'[&_img]:max-w-full [&_img]:rounded-lg'
];

/** Raw HTML appears as plain text, and react-markdown drops addresses such as javascript: links. */
export function Markdown({ content }: { readonly content: string }) {
	return (
		<div className={cx(styles)}>
			<ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
		</div>
	);
}
