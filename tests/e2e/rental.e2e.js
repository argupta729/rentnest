const { randomUUID } = require('node:crypto');
const { test, expect, devices } = require('@playwright/test');
const { AxeBuilder } = require('@axe-core/playwright');

const run = randomUUID();
const password = randomUUID();
const owner = 'browser-owner.' + run + '@rentnest.example';
const tenant = 'browser-tenant.' + run + '@rentnest.example';
const title = 'Terrace ' + run;
const createdAccounts = new Set([owner, tenant]);

async function checkAccessibility(page) {
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(results.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(node => node.target) }))).toEqual([]);
}

async function signUp(page, email, role) {
    await page.goto('/register');
    await page.getByLabel('Full name').fill(role + ' browser test');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('radio', { name: new RegExp('^' + role, 'i') }).check();
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('status')).toHaveText('Account created. Log in to continue.');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: 'Hide password' }).click();
    await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'password');
    await page.getByRole('button', { name: 'Log in' }).click();
}

test.afterAll(async () => {
    const pool = require('../../backend/src/config/db');
    try {
        await pool.query('DELETE p FROM properties p JOIN users u ON p.owner_id = u.id WHERE u.email IN (?)', [[...createdAccounts]]);
        await pool.query('DELETE FROM users WHERE email IN (?)', [[...createdAccounts]]);
    } finally {
        await pool.end();
    }
});

test('owner lists a home, tenant filters and saves it, and the owner answers the tenant inquiry', async ({ page, browser, baseURL }) => {
    await signUp(page, owner, 'owner');
    await expect(page.getByRole('heading', { name: 'My listings' })).toBeVisible();
    expect((await page.context().cookies()).find(cookie => cookie.name === 'rentnest_session')?.httpOnly).toBe(true);

    await page.getByRole('link', { name: 'New listing' }).click();
    await page.getByLabel('Listing title').fill(title);
    await page.getByLabel('City', { exact: true }).fill('Bengaluru');
    await page.getByLabel('Neighbourhood').fill('Indiranagar');
    await page.getByLabel('Description').fill('A sunny two-bedroom rental for the browser test.');
    await page.getByLabel('Monthly rent').fill('33000');
    await page.getByLabel('Bedrooms').fill('2');
    await page.getByLabel('Area').fill('950');
    await page.getByLabel('Furnishing').selectOption('Furnished');
    await page.getByRole('checkbox', { name: 'Balcony' }).check();
    await page.getByRole('button', { name: 'Create listing' }).click();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();

    await page.getByRole('link', { name: 'Edit ' + title }).click();
    await page.getByLabel('Monthly rent').fill('34500');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText(/34,500/)).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'My listings' })).toBeVisible();

    const tenantContext = await browser.newContext({ baseURL });
    try {
        const tenantPage = await tenantContext.newPage();
        await signUp(tenantPage, tenant, 'tenant');
        await expect(tenantPage.getByRole('heading', { name: 'Saved homes' })).toBeVisible();
        await tenantPage.goto('/');
        await tenantPage.getByLabel('Where are you looking?').fill(run);
        await tenantPage.getByRole('button', { name: 'Search homes' }).click();
        await expect(tenantPage.getByText('1 home available')).toBeVisible();
        await tenantPage.getByRole('button', { name: 'Rent, bedrooms & furnishing' }).click();
        await tenantPage.getByLabel('Minimum rent').fill('35000');
        await tenantPage.getByLabel('Maximum rent').fill('30000');
        await tenantPage.getByRole('button', { name: 'Apply filters' }).click();
        await expect(tenantPage.getByRole('alert')).toHaveText(/Maximum rent must be/);
        await tenantPage.getByLabel('Minimum rent').fill('30000');
        await tenantPage.getByLabel('Maximum rent').fill('35000');
        await tenantPage.getByLabel('Bedrooms').selectOption('2');
        await tenantPage.getByLabel('Furnishing').selectOption('Furnished');
        await tenantPage.getByLabel('Sort by').selectOption('price_asc');
        await tenantPage.getByRole('button', { name: 'Apply filters' }).click();
        await expect(tenantPage).toHaveURL(/sort=price_asc/);
        await expect(tenantPage.getByText('1 home available')).toBeVisible();
        await tenantPage.getByRole('link', { name: title }).click();
        await expect(tenantPage.getByRole('heading', { name: title })).toBeVisible();
        await expect(tenantPage.getByRole('listitem').filter({ hasText: 'Balcony' })).toBeVisible();
        await tenantPage.getByRole('button', { name: 'Save home' }).click();
        await expect(tenantPage.getByRole('button', { name: 'Save home' })).toHaveAttribute('aria-pressed', 'true');
        const inquiry = 'Could we arrange a viewing for next Wednesday?';
        const response = 'Wednesday afternoon is available for a viewing.';
        await tenantPage.getByLabel('Your message').fill(inquiry);
        await tenantPage.getByRole('button', { name: 'Send inquiry' }).click();
        await expect(tenantPage.getByText('Inquiry sent to the owner.')).toBeVisible();
        await tenantPage.getByRole('link', { name: 'View inquiry history' }).click();
        await expect(tenantPage.getByText('Awaiting reply', { exact: true })).toBeVisible();
        await page.reload();
        await expect(page.getByText('Inquiries awaiting reply').locator('..').locator('dd')).toHaveText('1');
        await page.getByRole('link', { name: 'Inquiry inbox' }).click();
        await expect(page.getByText(inquiry)).toBeVisible();
        await page.getByLabel('Your reply').fill(response);
        await page.getByRole('button', { name: 'Send reply' }).click();
        await expect(page.getByText(response)).toBeVisible();
        await checkAccessibility(page);
        await tenantPage.reload();
        await expect(tenantPage.getByText(response)).toBeVisible();
        await expect(tenantPage.getByText('Replied', { exact: true })).toBeVisible();
        let allowSavedResponse;
        const savedResponse = new Promise(resolve => { allowSavedResponse = resolve; });
        await tenantPage.route('**/api/properties/saved-status?*', async route => {
            await savedResponse;
            await route.continue();
        });
        try {
            await tenantPage.goto('/properties?q=' + run);
            await expect(tenantPage.getByRole('link', { name: title })).toBeVisible();
            await expect(tenantPage.getByRole('button', { name: 'Save ' + title, exact: true })).toHaveCount(0);
        } finally {
            allowSavedResponse();
        }
        await expect(tenantPage.getByRole('button', { name: 'Save ' + title })).toHaveAttribute('aria-pressed', 'true');
        await tenantPage.unroute('**/api/properties/saved-status?*');
        await tenantPage.getByRole('link', { name: 'Saved homes' }).click();
        await expect(tenantPage.getByRole('link', { name: title })).toBeVisible();
        await tenantPage.getByRole('button', { name: 'Remove ' + title + ' from saved homes' }).click();
        await expect(tenantPage.getByText('You haven’t saved any homes yet.')).toBeVisible();
        const [logout] = await Promise.all([
            tenantPage.waitForResponse(response => new URL(response.url()).pathname === '/api/auth/logout' &&
                response.request().method() === 'POST'),
            tenantPage.getByRole('button', { name: 'Log out' }).click(),
        ]);
        expect(logout.status()).toBe(204);
        await expect(tenantPage.getByRole('link', { name: 'Log in', exact: true })).toBeVisible();
        await tenantPage.goto('/dashboard');
        await expect(tenantPage.getByRole('heading', { name: 'Welcome back.' })).toBeVisible();
    } finally {
        await tenantContext.close();
    }
    await page.goto('/dashboard');
    await expect(page.getByText('Inquiries awaiting reply').locator('..').locator('dd')).toHaveText('0');
    await page.getByRole('button', { name: 'Unpublish' }).click();
    await expect(page.getByText('Unpublished', { exact: true })).toBeVisible();
    await page.goto('/properties?q=' + run);
    await expect(page.getByText('No homes match these filters.')).toBeVisible();
});

test('mobile navigation and form controls support keyboard use and pass axe', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ ...devices['Pixel 7'], baseURL });
    try {
        const page = await context.newPage();
        await page.goto('/');
        await expect(page.getByRole('heading', { name: 'Find a place to feel at home.' })).toBeVisible();
        await page.keyboard.press('Tab');
        await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
        await page.getByRole('button', { name: 'Menu' }).click();
        const navigation = page.getByRole('navigation', { name: 'Main navigation' });
        await navigation.getByRole('link', { name: 'Find a home' }).click();
        await expect(page.getByRole('heading', { name: 'Explore homes.' })).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth === window.innerWidth)).toBe(true);
        await page.getByLabel('Search', { exact: true }).fill('No home matches this unique search');
        await page.getByRole('button', { name: 'Apply filters' }).click();
        await expect(page.getByText('No homes match these filters.')).toBeVisible();
        await checkAccessibility(page);
    } finally {
        await context.close();
    }
});

test('catalogue distinguishes a request failure from an empty search and retries', async ({ page }) => {
    await page.route('**/api/properties?*', route => route.fulfill({
        status: 503,
        json: { message: 'Catalogue is temporarily unavailable.' },
    }));
    await page.goto('/properties?q=' + run);
    await expect(page.getByRole('alert')).toHaveText(/Catalogue is temporarily unavailable/);
    await expect(page.getByText('No homes match these filters.')).toHaveCount(0);
    await page.unroute('**/api/properties?*');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText('No homes match these filters.')).toBeVisible();
});

for (const [device, options] of Object.entries({
    desktop: { viewport: { width: 1440, height: 900 } },
    mobile: devices['Pixel 7'],
})) {
    test('review all public and authenticated pages on ' + device, async ({ browser, baseURL }, testInfo) => {
        test.setTimeout(70000);
        const context = await browser.newContext({ baseURL, ...options });
        const page = await context.newPage();
        const routeOwner = 'review-owner-' + device + '.' + run + '@rentnest.example';
        const routeTenant = 'review-tenant-' + device + '.' + run + '@rentnest.example';
        const fixtureTitle = 'Review Home ' + device + ' ' + run;
        const originHeader = { Origin: baseURL };

        async function register(email, role) {
            const response = await context.request.post('/api/auth/register', {
                headers: originHeader, data: { name: role + ' review', email, password, role },
            });
            expect(response.status()).toBe(201);
            createdAccounts.add(email);
        }
        async function login(email) {
            const response = await context.request.post('/api/auth/login', {
                headers: originHeader, data: { email, password },
            });
            expect(response.status()).toBe(200);
            return { ...originHeader, 'X-CSRF-Token': (await response.json()).csrfToken };
        }
        async function logout(headers) {
            expect((await context.request.post('/api/auth/logout', { headers })).status()).toBe(204);
        }
        async function review(name, path, heading) {
            await test.step(name, async () => {
                await page.goto(path);
                await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
                expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
                await checkAccessibility(page);
                if (process.env.RENTNEST_CAPTURE === '1') {
                    await page.screenshot({ path: testInfo.outputPath(name + '.png'), fullPage: true });
                }
            });
        }

        try {
            await register(routeOwner, 'owner');
            let headers = await login(routeOwner);
            const created = await context.request.post('/api/properties', {
                headers,
                data: {
                    title: fixtureTitle, description: 'A synthetic home for the browser audit.',
                    rent: 27000, city: 'Pune', location: 'Koregaon Park', property_type: 'Studio',
                    bedrooms: 0, area_sqft: 720, image: '/homes/studio.jpg',
                },
            });
            expect(created.status()).toBe(201);
            const { id } = await created.json();
            await logout(headers);

            await review('home', '/', 'Find a place to feel at home.');
            await review('catalogue', '/properties?q=' + run, 'Explore homes.');
            await expect(page.getByRole('link', { name: fixtureTitle })).toBeVisible();
            await review('listing-detail', '/properties/' + id, fixtureTitle);
            await expect(page.getByRole('link', { name: 'Log in to save' })).toBeVisible();
            await review('missing-listing', '/properties/invalid-id', 'Listing unavailable');
            await review('catalogue-out-of-range', '/properties?q=' + run + '&page=100', 'Explore homes.');
            await page.getByRole('button', { name: 'Back to first page' }).click();
            await expect(page.getByRole('link', { name: fixtureTitle })).toBeVisible();
            await review('login', '/login', 'Welcome back.');
            await review('registration', '/register', 'Create an account');
            await review('not-found', '/unknown-page', 'Page not found');
            await review('anonymous-owner-redirect', '/dashboard/listings/new', 'Welcome back.');

            headers = await login(routeOwner);
            await review('owner-dashboard', '/dashboard', 'My listings');
            await expect(page.getByRole('heading', { name: fixtureTitle })).toBeVisible();
            await review('owner-inbox', '/dashboard/inquiries', 'Inquiry inbox');
            await expect(page.getByText('Inquiries from tenants will appear here.')).toBeVisible();
            await review('new-listing', '/dashboard/listings/new', 'New listing');
            await expect(page.getByLabel('Monthly rent')).toBeVisible();
            await review('edit-listing', '/dashboard/listings/' + id + '/edit', 'Edit listing');
            await expect(page.getByLabel('Listing title')).toHaveValue(fixtureTitle);
            await logout(headers);

            await register(routeTenant, 'tenant');
            headers = await login(routeTenant);
            await review('empty-saved-homes', '/dashboard', 'Saved homes');
            await expect(page.getByText('You haven’t saved any homes yet.')).toBeVisible();
            await review('empty-inquiry-history', '/dashboard/inquiries', 'Inquiry history');
            await expect(page.getByText('You haven’t sent any inquiries yet.')).toBeVisible();
            expect((await context.request.put('/api/properties/saved/' + id, { headers })).status()).toBe(204);
            await review('saved-homes', '/dashboard', 'Saved homes');
            await expect(page.getByRole('link', { name: fixtureTitle })).toBeVisible();
            await review('tenant-owner-redirect', '/dashboard/listings/new', 'Saved homes');
            await review('inquiry-form', '/properties/' + id, fixtureTitle);
            await expect(page.getByLabel('Your message')).toBeVisible();
            expect((await context.request.post('/api/inquiries/property/' + id, {
                headers, data: { message: 'When can we visit this lovely home?' },
            })).status()).toBe(201);
            await review('inquiry-history', '/dashboard/inquiries', 'Inquiry history');
            await expect(page.getByText('When can we visit this lovely home?')).toBeVisible();
            await logout(headers);
            await login(routeOwner);
            await review('owner-reply-form', '/dashboard/inquiries', 'Inquiry inbox');
            await expect(page.getByLabel('Your reply')).toBeVisible();
        } finally {
            await context.close();
        }
    });
}

async function enhancementShot(page, info, name) {
    if (process.env.RENTNEST_CAPTURE !== '1') return;
    await page.locator('img').evaluateAll(images => Promise.allSettled(images.map(image => {
        image.loading = 'eager';
        return image.decode();
    })));
    await page.screenshot({ path: info.outputPath('enhancement-' + name + '.jpg'), fullPage: true, quality: 80 });
}

test('public navigation, About and keyboard-operable FAQs are accessible', async ({ page }, info) => {
    await page.goto('/');
    await enhancementShot(page, info, 'home-footer');
    const navigation = page.getByRole('navigation', { name: 'Main navigation' });
    const menu = navigation.getByRole('button', { name: 'Menu' });
    if (await menu.isVisible()) await menu.click();
    await navigation.getByRole('link', { name: 'About Us' }).click();
    await expect(page.getByRole('heading', { name: 'More room to find home.' })).toBeVisible();
    await checkAccessibility(page);
    await enhancementShot(page, info, 'about');
    await page.getByRole('navigation', { name: 'Footer explore' }).getByRole('link', { name: 'FAQs' }).click();
    await expect(page.getByRole('heading', { name: 'Frequently asked questions' })).toBeVisible();
    const question = page.locator('summary').filter({ hasText: 'Does RentNest process rental payments?' });
    await question.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Payments are outside the platform.')).toBeVisible();
    await checkAccessibility(page);
    await enhancementShot(page, info, 'faq');
    await page.getByRole('navigation', { name: 'Footer property types' }).getByRole('link', { name: 'Apartments' }).click();
    await expect(page).toHaveURL(/property_type=Apartment/);
    await page.setViewportSize({ width: 390, height: 844 });
    for (const route of ['/about', '/faq']) {
        await page.goto(route);
        await checkAccessibility(page);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
});

test('mobile contact retries a failed request and confirms actual persistence', async ({ browser, baseURL }, info) => {
    const context = await browser.newContext({ ...devices['Pixel 7'], baseURL });
    const page = await context.newPage();
    const email = 'browser-support.' + run + '@rentnest.example';
    try {
        await page.goto('/');
        const menu = page.getByRole('button', { name: 'Menu' });
        await menu.click();
        await page.keyboard.press('Escape');
        await expect(menu).toBeFocused();
        await expect(menu).toHaveAttribute('aria-expanded', 'false');
        await menu.click();
        await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Contact Us' }).click();
        await expect(page.getByRole('heading', { name: 'Contact Us' })).toBeVisible();
        await checkAccessibility(page);
        const block = route => route.fulfill({ status: 503, json: { message: 'Try again shortly.' } });
        await page.route('**/api/contact', block, { times: 1 });
        await page.getByLabel('Full name').fill('Demo Visitor');
        await page.getByLabel('Email address').fill(email);
        await page.getByLabel('Subject').fill('Question about listings');
        await page.getByLabel('Message category').selectOption('listing');
        await page.getByLabel('Message', { exact: true }).fill('How do I update a listing after publishing it?');
        await page.getByRole('button', { name: 'Send message' }).click();
        await expect(page.getByRole('alert')).toContainText('Try again shortly.');
        await page.getByRole('button', { name: 'Send message' }).click();
        const contactStatus = page.getByRole('status');
        await expect(contactStatus).toContainText('Message sent successfully!');
        await expect(contactStatus).toContainText("Thank you for reaching out to RentNest. We've received your message and will get back to you as soon as possible.");
        await expect(contactStatus).not.toContainText(/reference/i);
        await checkAccessibility(page);
        const pool = require('../../backend/src/config/db');
        const [[stored]] = await pool.execute('SELECT status FROM contact_submissions WHERE email = ?', [email]);
        expect(stored.status).toBe('open');
        await page.getByRole('button', { name: 'Send another message' }).click();
        await expect(page.getByLabel('Full name')).toBeEmpty();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    } finally {
        const pool = require('../../backend/src/config/db');
        await pool.execute('DELETE FROM contact_submissions WHERE email = ?', [email]);
        await context.close();
    }
    const desktopContext = await browser.newContext({ baseURL });
    try {
        const desktop = await desktopContext.newPage();
        await desktop.goto('/contact');
        await checkAccessibility(desktop);
        await enhancementShot(desktop, info, 'contact');
    } finally {
        await desktopContext.close();
    }
});

test('owner gallery editing and keyboard-operable listing gallery work end to end', async ({ page }, info) => {
    const address = 'gallery-owner.' + run + '@rentnest.example';
    createdAccounts.add(address);
    await signUp(page, address, 'owner');
    const propertyTitle = 'The Sunroom Flat';
    await page.getByRole('link', { name: 'New listing' }).click();
    await page.getByLabel('Listing title').fill(propertyTitle);
    await page.getByLabel('City', { exact: true }).fill('Bengaluru');
    await page.getByLabel('Neighbourhood').fill('Indiranagar');
    await page.getByLabel('Description').fill('A furnished home for a synthetic gallery walkthrough.');
    await page.getByLabel('Monthly rent').fill('29000');
    await page.getByLabel('Bedrooms').fill('2');
    await page.getByLabel('Area').fill('920');
    await page.getByLabel('Add photos').setInputFiles([
        'frontend/public/homes/courtyard.jpg', 'frontend/public/homes/studio.jpg',
    ]);
    await page.getByLabel('Photo 1 description (cover)', { exact: true }).fill('Courtyard house sitting room');
    await page.getByLabel('Photo 2 description', { exact: true }).fill('Bright studio interior');
    await page.getByRole('button', { name: 'Make photo 2 the cover' }).click();
    await expect(page.getByLabel('Photo 1 description (cover)', { exact: true })).toHaveValue('Bright studio interior');
    await checkAccessibility(page);
    await enhancementShot(page, info, 'owner-photos');
    await page.getByRole('button', { name: 'Create listing' }).click();
    await expect(page.getByRole('heading', { name: propertyTitle })).toBeVisible();
    await page.goto('/properties?q=' + encodeURIComponent(propertyTitle));
    await page.getByRole('link', { name: propertyTitle, exact: true }).click();
    const gallery = page.getByRole('region', { name: 'Property photos' });
    await expect(gallery.getByRole('img', { name: 'Bright studio interior' })).toBeVisible();
    await expect(gallery.getByRole('status')).toHaveText('Photo 1 of 2');
    await enhancementShot(page, info, 'gallery');
    const zoom = gallery.getByRole('button', { name: 'View larger photo' });
    await zoom.click();
    const lightbox = page.getByRole('dialog', { name: 'Expanded property photo' });
    await expect(lightbox).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(lightbox.getByRole('status')).toHaveText('Photo 2 of 2');
    await page.keyboard.press('Escape');
    await expect(zoom).toBeFocused();
    await checkAccessibility(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(gallery.getByRole('button', { name: 'View photo 1' })).toBeVisible();
    await checkAccessibility(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.goto('/dashboard');
    await page.getByRole('link', { name: 'Edit ' + propertyTitle }).click();
    await page.getByRole('button', { name: 'Remove photo 2' }).click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('heading', { name: propertyTitle })).toBeVisible();
});

test('browser console, network hygiene, storage privacy, and attribution render cleanly', async ({ page }) => {
    const consoleIssues = [];
    const pageErrors = [];
    const failedResponses = [];

    page.on('console', msg => {
        const text = msg.text();
        if (/^\[vite\] (connecting\.\.\.|connected\.)$/.test(text)) return;
        if (['error', 'warning', 'log', 'debug'].includes(msg.type())) {
            consoleIssues.push(`${msg.type()}: ${text}`);
        }
    });
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('response', response => {
        if (response.status() >= 400) {
            failedResponses.push(`${response.status()} ${response.url()}`);
        }
    });

    for (const route of ['/', '/properties', '/about', '/faq', '/contact', '/login', '/register']) {
        await page.goto(route);
        await page.waitForLoadState('networkidle');
    }

    await page.goto('/about');
    await expect(page.getByRole('heading', { name: 'Aryan Gupta' })).toBeVisible();
    await expect(page.getByText('Lead Developer & Project Maintainer')).toBeVisible();
    await expect(page.getByRole('link', { name: /github\.com\/argupta729/i })).toHaveAttribute('href', 'https://github.com/argupta729');
    await expect(page.getByText(/Divyanshi Tailor/)).toBeVisible();
    await expect(page.getByText(/Garima/)).toBeVisible();

    const browserStorage = await page.evaluate(() => ({
        localLength: window.localStorage.length,
        sessionLength: window.sessionStorage.length,
        cookies: document.cookie,
    }));
    expect(browserStorage.localLength).toBe(0);
    expect(browserStorage.sessionLength).toBe(0);
    expect(browserStorage.cookies).not.toContain('rentnest_session');
    expect(pageErrors).toEqual([]);
    expect(consoleIssues).toEqual([]);
    expect(failedResponses).toEqual([]);
});

test('registration challenge can expire and be completed again without loading a real provider', async ({ page }) => {
    await page.route('**/api/public-config', route => route.fulfill({ json: {
        registrationEnabled: true, contactEnabled: true, turnstileSiteKey: 'mock-site-key',
    } }));
    await page.route('https://challenges.cloudflare.com/**', route => route.fulfill({
        contentType: 'application/javascript', body: `
            window.turnstile = {
                render(container, options) {
                    for (const [label, callback] of [
                        ['Complete verification', () => options.callback('mock-token')],
                        ['Expire verification', () => options['expired-callback']()],
                    ]) {
                        const button = document.createElement('button');
                        button.type = 'button'; button.textContent = label;
                        button.addEventListener('click', callback);
                        container.append(button);
                    }
                    this.container = container;
                    return 'mock-widget';
                },
                remove() { this.container.replaceChildren(); },
            };
        `,
    }));
    let received;
    await page.route('**/api/auth/register', route => {
        received = route.request().postDataJSON();
        return route.fulfill({ status: 201, json: { message: 'Account created.' } });
    });
    await page.goto('/register');
    await page.getByLabel('Full name').fill('Synthetic visitor');
    await page.getByLabel('Email').fill('challenge-test@rentnest.example');
    await page.getByLabel('Password', { exact: true }).fill('synthetic-password-only');
    const submit = page.getByRole('button', { name: 'Create account' });
    await expect(submit).toBeDisabled();
    await page.getByRole('button', { name: 'Complete verification' }).click();
    await expect(submit).toBeEnabled();
    await page.getByRole('button', { name: 'Expire verification' }).click();
    await expect(page.getByRole('alert')).toContainText('Verification expired');
    await expect(submit).toBeDisabled();
    await page.getByRole('button', { name: 'Retry verification' }).click();
    await page.getByRole('button', { name: 'Complete verification' }).click();
    await submit.click();
    await expect(page).toHaveURL(/\/login$/);
    expect(received.challengeToken).toBe('mock-token');
});
