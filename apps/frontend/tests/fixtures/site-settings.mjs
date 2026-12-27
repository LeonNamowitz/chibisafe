const pages = {
	'privacy-policy': 'privacyPolicyPageContent',
	'terms-of-service': 'termsOfServicePageContent',
	rules: 'rulesPageContent',
	faq: 'faqPageContent'
};
let settings;
let anonymous;

function reset() {
	settings = {
		includeOriginalFilename: { type: 'boolean', value: false },
		rateLimitMax: { type: 'number', value: 1000 },
		rateLimitWindowSeconds: { type: 'number', value: 60 },
		siteDescription: { type: 'string', value: '' },
		siteKeywords: { type: 'string', value: '' },
		...Object.fromEntries(Object.values(pages).map(key => [key, { type: 'string', value: '' }]))
	};
	anonymous = 12;
}
reset();

export const siteSettings = () => ({
	...settings,
	publishedPages: {
		type: 'array',
		value: Object.keys(pages).filter(page => settings[pages[page]].value.trim())
	}
});

export function patchSiteSettings(body) {
	for (const key of Object.keys(settings)) if (body[key]) settings[key].value = body[key].value;
}

/** Text pages and the purge of anonymous files. The first purge finds one file more than was confirmed. */
export async function serveSiteSettings(request, url, response, entry) {
	const send = (value, status = 200) => {
		response.statusCode = status;
		response.end(JSON.stringify(value));
		return true;
	};
	if (url.pathname === '/__fixture/site-settings') {
		reset();
		return send({});
	}
	const page = /^\/api\/v1\/pages\/([a-z-]+)$/.exec(url.pathname)?.[1];
	if (page) {
		const content = settings[pages[page]]?.value;
		return content?.trim() ? send({ content }) : send({ message: 'Page not found' }, 404);
	}
	if (url.pathname === '/api/v1/admin/files/anonymous')
		return send({ count: anonymous, totalSize: anonymous * 1_000_000 });
	if (url.pathname === '/api/v1/admin/files/purge-anonymous') {
		let body = '';
		for await (const chunk of request) body += chunk;
		entry.body = JSON.parse(body);
		if (anonymous === 12) anonymous += 1;
		if (entry.body.count !== anonymous) return send({ message: 'The number of files has changed.' }, 409);
		anonymous = 0;
		return send({ deleted: entry.body.count });
	}
	return false;
}
