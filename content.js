// Antigravity Recipe Filter - Content Script (v2.0 - Enhanced Detection)

// --- Utilities ---
const log = (msg) => console.log(`%c[Recipe Filter] ${msg}`, 'color: #00FF94; font-weight: bold;');
const warn = (msg) => console.warn(`%c[Recipe Filter] ${msg}`, 'color: #FFAA00; font-weight: bold;');

let uiCreated = false;

// --- ENHANCED EXTRACTION LOGIC ---

async function findRecipeData() {
    // Strategy 0: YouTube Video Description (Special handling for cooking videos)
    if (isYouTubePage()) {
        const youtubeResult = await extractFromYouTube();
        if (youtubeResult) {
            log('✓ Found recipe in YouTube video description');
            return youtubeResult;
        }
    }

    // Strategy 1: JSON-LD Schema (Most reliable - used by most modern recipe sites)
    const jsonLdResult = extractFromJsonLd();
    if (jsonLdResult) {
        log('✓ Found recipe via JSON-LD schema');
        return jsonLdResult;
    }

    // Strategy 2: Microdata (itemtype="http://schema.org/Recipe")
    const microdataResult = extractFromMicrodata();
    if (microdataResult) {
        log('✓ Found recipe via Microdata');
        return microdataResult;
    }

    // Strategy 3: Popular WordPress Recipe Plugins
    const pluginResult = extractFromRecipePlugins();
    if (pluginResult) {
        log('✓ Found recipe via WordPress plugin');
        return pluginResult;
    }

    // Strategy 4: Generic DOM Heuristics (Last resort)
    const heuristicResult = extractFromHeuristics();
    if (heuristicResult) {
        log('✓ Found recipe via DOM heuristics');
        return heuristicResult;
    }

    // Silently return null for non-recipe pages
    return null;
}

// --- Strategy 0: YouTube ---
function isYouTubePage() {
    return window.location.hostname.includes('youtube.com') &&
        window.location.pathname.includes('/watch');
}

async function extractFromYouTube() {
    // Get video title
    const titleEl = document.querySelector('h1.ytd-video-primary-info-renderer, h1.ytd-watch-metadata yt-formatted-string, #title h1 yt-formatted-string');
    const videoTitle = titleEl?.textContent?.trim() || document.title.replace(' - YouTube', '').trim();

    // Get description element and text
    let descriptionEl = document.querySelector('#description-inline-expander, ytd-text-inline-expander, #description');
    let descriptionText = '';

    // Try multiple selectors for description text
    const descSelectors = [
        '#description-inline-expander yt-attributed-string',
        'ytd-text-inline-expander #content',
        '#description ytd-text-inline-expander',
        '#description yt-formatted-string',
        '#description-text',
        'ytd-expander #content',
        '#meta #description',
        'ytd-watch-metadata #description',
        '#structured-description'
    ];

    for (const selector of descSelectors) {
        const el = document.querySelector(selector);
        if (el) {
            descriptionText = el.textContent || el.innerText || '';
            descriptionEl = el;
            if (descriptionText.length > 50) break;
        }
    }

    if (!descriptionText || descriptionText.length < 20) {
        log('YouTube: Description not found or too short');
        return null;
    }

    log(`YouTube: Found description (${descriptionText.length} chars)`);

    // STEP 1: Try to find recipe links in the description
    const recipeLinks = findRecipeLinks(descriptionEl);
    if (recipeLinks.length > 0) {
        log(`YouTube: Found ${recipeLinks.length} potential recipe link(s)`);

        // Try to fetch recipe from the first valid link
        for (const link of recipeLinks) {
            try {
                log(`YouTube: Fetching recipe from: ${link}`);
                const result = await fetchRecipeFromLink(link);
                if (result && result.ingredients && result.ingredients.length >= 2) {
                    result.name = result.name || videoTitle;
                    result.source = link;
                    log(`YouTube: Successfully fetched recipe from link!`);
                    return result;
                }
            } catch (e) {
                warn(`YouTube: Failed to fetch from ${link}: ${e.message}`);
            }
        }
    }

    // STEP 2: Parse the description text directly for written recipes
    const parsedResult = parseYouTubeDescription(descriptionText, videoTitle);
    if (parsedResult) {
        return parsedResult;
    }

    // STEP 3: If we found recipe links but couldn't fetch, show them as options
    if (recipeLinks.length > 0) {
        return {
            name: videoTitle,
            ingredients: [],
            instructions: [],
            recipeLinks: recipeLinks,
            isLinkOnly: true
        };
    }

    return null;
}

// Find recipe links in YouTube description
function findRecipeLinks(descriptionEl) {
    const links = [];

    if (!descriptionEl) return links;

    // Get all anchor tags in description
    const anchors = descriptionEl.querySelectorAll('a[href]');

    // Patterns that indicate recipe links
    const recipeUrlPatterns = [
        /recipe/i,
        /ingredients/i,
        /cooking/i,
        /babi\.sh/i,  // Babish
        /joshuaweissman\.com/i,
        /seriouseats\.com/i,
        /allrecipes\.com/i,
        /foodnetwork\.com/i,
        /bonappetit\.com/i,
        /epicurious\.com/i,
        /tasty\.co/i,
        /delish\.com/i,
        /food52\.com/i,
        /smittenkitchen\.com/i,
        /budgetbytes\.com/i,
        /minimalistbaker\.com/i,
        /halfbakedharvest\.com/i,
        /pinchofyum\.com/i,
        /cookieandkate\.com/i,
        /loveandlemons\.com/i,
        /thekitchn\.com/i,
        /simplyrecipes\.com/i
    ];

    // Words near the link that indicate it's a recipe
    const contextPatterns = [
        /full recipe/i,
        /get the recipe/i,
        /recipe here/i,
        /ingredients.*link/i,
        /written recipe/i,
        /blog post/i,
        /recipe link/i,
        /recipe below/i
    ];

    for (const anchor of anchors) {
        const href = anchor.href;
        const text = anchor.textContent || '';

        // Skip YouTube internal links, social media, and common non-recipe links
        if (href.includes('youtube.com') ||
            href.includes('youtu.be') ||
            href.includes('instagram.com') ||
            href.includes('twitter.com') ||
            href.includes('facebook.com') ||
            href.includes('tiktok.com') ||
            href.includes('amazon.com') ||
            href.includes('amzn.to') ||
            href.includes('patreon.com') ||
            href.includes('merch') ||
            href.includes('shop')) {
            continue;
        }

        // Check if URL matches recipe patterns
        const isRecipeUrl = recipeUrlPatterns.some(p => p.test(href));

        // Check link text
        const hasRecipeText = /recipe|ingredients|full recipe/i.test(text);

        // Check surrounding context (parent element text)
        const parentText = anchor.parentElement?.textContent || '';
        const hasRecipeContext = contextPatterns.some(p => p.test(parentText));

        if (isRecipeUrl || hasRecipeText || hasRecipeContext) {
            // Convert YouTube redirect URLs to actual URLs
            let finalUrl = href;
            if (href.includes('youtube.com/redirect')) {
                try {
                    const urlParams = new URL(href).searchParams;
                    finalUrl = urlParams.get('q') || href;
                } catch (e) { }
            }

            if (!links.includes(finalUrl)) {
                links.push(finalUrl);
            }
        }
    }

    // Also check for URLs in text (not linked)
    const textContent = descriptionEl.textContent || '';
    const urlRegex = /https?:\/\/[^\s<>"{}|\\^`\[\]]+/g;
    const textUrls = textContent.match(urlRegex) || [];

    for (const url of textUrls) {
        if (recipeUrlPatterns.some(p => p.test(url)) && !links.includes(url)) {
            links.push(url);
        }
    }

    return links.slice(0, 3); // Limit to first 3 links
}

// Fetch recipe from external link via background script
async function fetchRecipeFromLink(url) {
    return new Promise((resolve, reject) => {
        chrome.runtime.sendMessage(
            { action: 'fetchRecipeFromUrl', url: url },
            (response) => {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                } else if (response && response.success) {
                    resolve(response.data);
                } else {
                    reject(new Error(response?.error || 'Unknown error'));
                }
            }
        );
    });
}

function parseYouTubeDescription(text, videoTitle) {
    const lines = text.split('\n').map(line => line.trim()).filter(Boolean);

    let ingredients = [];
    let instructions = [];
    let currentSection = null;

    // Patterns to detect section headers
    const ingredientPatterns = [
        /^ingredients?:?$/i,
        /^🛒\s*ingredients?/i,
        /^what you.*(need|ll need)/i,
        /^groceries?:?$/i,
        /^shopping list:?$/i,
        /^for the .+:$/i,  // "For the sauce:", "For the dough:"
        /^you.*(will need|ll need)/i
    ];

    const instructionPatterns = [
        /^instructions?:?$/i,
        /^directions?:?$/i,
        /^method:?$/i,
        /^steps?:?$/i,
        /^how to (make|cook|prepare)/i,
        /^recipe:?$/i,
        /^👨‍🍳\s*(instructions?|method)/i,
        /^preparation:?$/i,
        /^procedure:?$/i
    ];

    const endPatterns = [
        /^follow me/i,
        /^subscribe/i,
        /^my (social|links)/i,
        /^connect with me/i,
        /^music:?/i,
        /^video gear/i,
        /^equipment/i,
        /^camera:/i,
        /^#\w+/,  // Hashtags usually at the end
        /^filmed on/i,
        /^shot on/i,
        /^edited (with|using|by)/i
    ];

    for (const line of lines) {
        // Check if we hit an end section
        if (endPatterns.some(p => p.test(line))) {
            currentSection = null;
            continue;
        }

        // Check for ingredient header
        if (ingredientPatterns.some(p => p.test(line))) {
            currentSection = 'ingredients';
            continue;
        }

        // Check for instruction header
        if (instructionPatterns.some(p => p.test(line))) {
            currentSection = 'instructions';
            continue;
        }

        // Add content based on current section
        if (currentSection === 'ingredients') {
            // Clean up common prefixes
            const cleaned = line
                .replace(/^[-•*◦▪️✓✔️☐□►→]\s*/, '')  // Remove bullet points
                .replace(/^\d+[\.\)]\s*/, '')  // Remove numbered prefixes
                .replace(/^\s*-\s*/, '')  // Remove dashes
                .trim();

            if (cleaned.length > 2 && cleaned.length < 200 && !cleaned.startsWith('http')) {
                ingredients.push(cleaned);
            }
        } else if (currentSection === 'instructions') {
            const cleaned = line
                .replace(/^[-•*◦▪️►→]\s*/, '')  // Remove bullets
                .replace(/^\d+[\.\)]\s*/, '')  // Remove numbers (we'll add our own)
                .trim();

            if (cleaned.length > 5 && cleaned.length < 500 && !cleaned.startsWith('http')) {
                instructions.push(cleaned);
            }
        }
    }

    // Need at least some ingredients to consider it a recipe
    if (ingredients.length >= 2) {
        // Clean up the title
        let name = videoTitle
            .replace(/\s*[-|]\s*youtube$/i, '')
            .replace(/\s*recipe$/i, '')
            .trim();

        return {
            name: name || 'YouTube Recipe',
            ingredients,
            instructions
        };
    }

    // Fallback: Try to detect ingredient-like lines anywhere
    // (for descriptions without clear headers)
    const possibleIngredients = lines.filter(line => {
        // Looks like an ingredient: starts with number/measurement
        return /^\d/.test(line) &&
            /\b(cup|cups|tbsp|tsp|oz|lb|lbs|g|kg|ml|piece|pieces|clove|cloves|pinch|bunch|can|cans|package|stick|sticks)\b/i.test(line) &&
            line.length < 100 &&
            !line.startsWith('http');
    });

    if (possibleIngredients.length >= 3) {
        return {
            name: videoTitle.replace(/\s*[-|]\s*youtube$/i, '').trim() || 'YouTube Recipe',
            ingredients: possibleIngredients,
            instructions: []
        };
    }

    return null;
}

// --- Strategy 1: JSON-LD ---
function extractFromJsonLd() {
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');

    for (const script of scripts) {
        try {
            let data = JSON.parse(script.textContent);
            const recipe = findRecipeInObject(data);
            if (recipe && recipe.recipeIngredient && recipe.recipeIngredient.length > 0) {
                return parseSchemaRecipe(recipe);
            }
        } catch (e) {
            // JSON parse error, continue
        }
    }
    return null;
}

// Recursively find Recipe object in JSON-LD
function findRecipeInObject(obj) {
    if (!obj) return null;

    // Handle arrays
    if (Array.isArray(obj)) {
        for (const item of obj) {
            const found = findRecipeInObject(item);
            if (found) return found;
        }
        return null;
    }

    // Handle objects
    if (typeof obj === 'object') {
        // Check if this is a Recipe
        const type = obj['@type'];
        if (type === 'Recipe' || (Array.isArray(type) && type.includes('Recipe'))) {
            return obj;
        }

        // Check @graph (common in WordPress/Yoast SEO)
        if (obj['@graph']) {
            return findRecipeInObject(obj['@graph']);
        }

        // Check nested objects
        for (const key of Object.keys(obj)) {
            if (typeof obj[key] === 'object') {
                const found = findRecipeInObject(obj[key]);
                if (found) return found;
            }
        }
    }

    return null;
}

// Parse Schema.org Recipe format
function parseSchemaRecipe(recipe) {
    // Get ingredients
    let ingredients = [];
    if (recipe.recipeIngredient) {
        ingredients = Array.isArray(recipe.recipeIngredient)
            ? recipe.recipeIngredient
            : [recipe.recipeIngredient];
    }

    // Get instructions
    let instructions = [];
    if (recipe.recipeInstructions) {
        instructions = parseInstructions(recipe.recipeInstructions);
    }

    // Get name
    let name = recipe.name || document.title.split(/[|\-–—]/)[0].trim();

    return { name, ingredients, instructions };
}

// Handle various instruction formats in schema
function parseInstructions(raw) {
    if (!raw) return [];

    // String format
    if (typeof raw === 'string') {
        // Could be HTML or plain text
        const div = document.createElement('div');
        div.innerHTML = raw;
        const text = div.textContent || div.innerText;
        return text.split(/\n+/).filter(s => s.trim().length > 0);
    }

    // Array format
    if (Array.isArray(raw)) {
        const results = [];
        for (const item of raw) {
            if (typeof item === 'string') {
                results.push(item);
            } else if (item.text) {
                results.push(item.text);
            } else if (item.name && item['@type'] === 'HowToStep') {
                results.push(item.name);
            } else if (item.itemListElement) {
                // HowToSection - nested steps
                results.push(...parseInstructions(item.itemListElement));
            }
        }
        return results.filter(s => s && s.trim().length > 0);
    }

    return [];
}

// --- Strategy 2: Microdata ---
function extractFromMicrodata() {
    const recipeEl = document.querySelector('[itemtype*="schema.org/Recipe"]');
    if (!recipeEl) return null;

    const name = recipeEl.querySelector('[itemprop="name"]')?.textContent?.trim()
        || document.title.split(/[|\-–—]/)[0].trim();

    const ingredientEls = recipeEl.querySelectorAll('[itemprop="recipeIngredient"], [itemprop="ingredients"]');
    const ingredients = Array.from(ingredientEls).map(el => el.textContent.trim()).filter(Boolean);

    const instructionEls = recipeEl.querySelectorAll('[itemprop="recipeInstructions"] li, [itemprop="recipeInstructions"] p');
    let instructions = Array.from(instructionEls).map(el => el.textContent.trim()).filter(Boolean);

    // Fallback: single instruction block
    if (instructions.length === 0) {
        const block = recipeEl.querySelector('[itemprop="recipeInstructions"]');
        if (block) {
            instructions = block.textContent.split(/\n+/).map(s => s.trim()).filter(Boolean);
        }
    }

    if (ingredients.length > 0) {
        return { name, ingredients, instructions };
    }

    return null;
}

// --- Strategy 3: WordPress Recipe Plugins ---
function extractFromRecipePlugins() {
    // WPRM (WP Recipe Maker) - Very popular
    const wprmIngredients = document.querySelectorAll('.wprm-recipe-ingredient');
    if (wprmIngredients.length > 0) {
        const name = document.querySelector('.wprm-recipe-name')?.textContent?.trim()
            || document.title.split(/[|\-–—]/)[0].trim();
        const ingredients = Array.from(wprmIngredients).map(el => el.textContent.trim());
        const instructions = Array.from(document.querySelectorAll('.wprm-recipe-instruction'))
            .map(el => el.textContent.trim());
        return { name, ingredients, instructions };
    }

    // Tasty Recipes
    const tastyIngredients = document.querySelectorAll('.tasty-recipes-ingredients li');
    if (tastyIngredients.length > 0) {
        const name = document.querySelector('.tasty-recipes-title')?.textContent?.trim()
            || document.title.split(/[|\-–—]/)[0].trim();
        const ingredients = Array.from(tastyIngredients).map(el => el.textContent.trim());
        const instructions = Array.from(document.querySelectorAll('.tasty-recipes-instructions li'))
            .map(el => el.textContent.trim());
        return { name, ingredients, instructions };
    }

    // Recipe Card Blocks (Gutenberg)
    const rcbIngredients = document.querySelectorAll('.recipe-card-ingredients li, .wp-block-recipe-card-blocks-recipe-card .ingredients li');
    if (rcbIngredients.length > 0) {
        const name = document.querySelector('.recipe-card-title, .wp-block-recipe-card-blocks-recipe-card .recipe-title')?.textContent?.trim()
            || document.title.split(/[|\-–—]/)[0].trim();
        const ingredients = Array.from(rcbIngredients).map(el => el.textContent.trim());
        const instructions = Array.from(document.querySelectorAll('.recipe-card-instructions li, .wp-block-recipe-card-blocks-recipe-card .instructions li'))
            .map(el => el.textContent.trim());
        return { name, ingredients, instructions };
    }

    // EasyRecipe
    const easyIngredients = document.querySelectorAll('.ERSIngredients li, .easyrecipe .ingredient');
    if (easyIngredients.length > 0) {
        const name = document.querySelector('.ERSName, .easyrecipe .fn')?.textContent?.trim()
            || document.title.split(/[|\-–—]/)[0].trim();
        const ingredients = Array.from(easyIngredients).map(el => el.textContent.trim());
        const instructions = Array.from(document.querySelectorAll('.ERSInstructions li, .easyrecipe .instructions li'))
            .map(el => el.textContent.trim());
        return { name, ingredients, instructions };
    }

    // Mediavine Create
    const mvIngredients = document.querySelectorAll('.mv-create-ingredients li');
    if (mvIngredients.length > 0) {
        const name = document.querySelector('.mv-create-title')?.textContent?.trim()
            || document.title.split(/[|\-–—]/)[0].trim();
        const ingredients = Array.from(mvIngredients).map(el => el.textContent.trim());
        const instructions = Array.from(document.querySelectorAll('.mv-create-instructions li'))
            .map(el => el.textContent.trim());
        return { name, ingredients, instructions };
    }

    // Generic recipe card classes
    const genericIngredients = document.querySelectorAll('.recipe-ingredients li, .ingredients-list li, .ingredient-list li');
    if (genericIngredients.length > 0) {
        const name = document.querySelector('.recipe-title, .recipe-name, h1.entry-title, h1')?.textContent?.trim()
            || document.title.split(/[|\-–—]/)[0].trim();
        const ingredients = Array.from(genericIngredients).map(el => el.textContent.trim());
        const instructions = Array.from(document.querySelectorAll('.recipe-instructions li, .instructions-list li, .instruction-list li, .directions li'))
            .map(el => el.textContent.trim());
        if (ingredients.length >= 3) {
            return { name, ingredients, instructions };
        }
    }

    return null;
}

// --- Strategy 4: DOM Heuristics ---
function extractFromHeuristics() {
    // Find "Ingredients" header anywhere on the page
    const allElements = document.querySelectorAll('h1, h2, h3, h4, h5, h6, strong, b, .heading, [class*="title"], [class*="heading"]');

    let ingredientHeader = null;
    for (const el of allElements) {
        const text = el.textContent.trim().toLowerCase();
        if ((text === 'ingredients' || text.startsWith('ingredients')) && text.length < 30) {
            ingredientHeader = el;
            break;
        }
    }

    if (!ingredientHeader) return null;

    // Find the list after the header
    let ingredients = [];
    let current = ingredientHeader.nextElementSibling;
    let searchDepth = 0;

    while (current && searchDepth < 10) {
        // Check for list
        if (current.tagName === 'UL' || current.tagName === 'OL') {
            const items = current.querySelectorAll('li');
            if (items.length >= 2) {
                ingredients = Array.from(items).map(li => li.textContent.trim());
                break;
            }
        }

        // Check for div containing list
        const nestedList = current.querySelector('ul, ol');
        if (nestedList) {
            const items = nestedList.querySelectorAll('li');
            if (items.length >= 2) {
                ingredients = Array.from(items).map(li => li.textContent.trim());
                break;
            }
        }

        current = current.nextElementSibling;
        searchDepth++;
    }

    if (ingredients.length < 2) return null;

    // Find instructions similarly
    let instructions = [];
    let instructionHeader = null;

    for (const el of allElements) {
        const text = el.textContent.trim().toLowerCase();
        if ((text === 'instructions' || text === 'directions' || text === 'method' ||
            text.startsWith('instructions') || text.startsWith('directions')) && text.length < 30) {
            instructionHeader = el;
            break;
        }
    }

    if (instructionHeader) {
        current = instructionHeader.nextElementSibling;
        searchDepth = 0;

        while (current && searchDepth < 10) {
            if (current.tagName === 'UL' || current.tagName === 'OL') {
                const items = current.querySelectorAll('li');
                if (items.length >= 1) {
                    instructions = Array.from(items).map(li => li.textContent.trim());
                    break;
                }
            }

            // Paragraphs as steps
            if (current.tagName === 'P' && current.textContent.trim().length > 20) {
                instructions.push(current.textContent.trim());
            }

            const nestedList = current.querySelector('ol, ul');
            if (nestedList) {
                const items = nestedList.querySelectorAll('li');
                if (items.length >= 1) {
                    instructions = Array.from(items).map(li => li.textContent.trim());
                    break;
                }
            }

            current = current.nextElementSibling;
            searchDepth++;
        }
    }

    const name = document.querySelector('h1')?.textContent?.trim()
        || document.title.split(/[|\-–—]/)[0].trim();

    return { name, ingredients, instructions };
}


// --- UI Injection (unchanged from before) ---
function createUI(data) {
    if (uiCreated) return;
    uiCreated = true;

    log(`Creating UI for: ${data.name}`);
    log(`Found ${data.ingredients.length} ingredients, ${data.instructions.length} instructions`);

    const root = document.createElement('div');
    root.id = 'rf-root';

    root.innerHTML = `
    <!-- FAB -->
    <div class="rf-fab" id="rf-fab">
      <svg class="rf-fab-icon" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
      </svg>
      <span class="rf-fab-text">Skip to Food</span>
    </div>

    <!-- Modal -->
    <div class="rf-modal" id="rf-modal">
      <div class="rf-header">
        <h2 class="rf-title">${escapeHtml(data.name)}</h2>
        <button class="rf-close" id="rf-close">
          <svg width="20" height="20" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>
          </svg>
        </button>
      </div>
      
      <div class="rf-content">
        <div class="rf-section-title">Ingredients (${data.ingredients.length})</div>
        <ul class="rf-list" id="rf-ingredients-list">
          ${data.ingredients.map(ing => `
            <li class="rf-list-item">
              <div class="rf-checkbox">
                <svg class="rf-check-icon" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M5 13l4 4L19 7" />
                </svg>
              </div>
              <span class="rf-text">${escapeHtml(ing)}</span>
            </li>
          `).join('')}
        </ul>

        ${data.instructions.length > 0 ? `
            <div class="rf-section-title" style="margin-top:32px;">Instructions (${data.instructions.length} steps)</div>
            <ul class="rf-list">
            ${data.instructions.map((step, idx) => `
                <li class="rf-list-item">
                <span class="rf-text" style="opacity: 0.9;"><strong style="color:#00FF94; margin-right:8px;">${idx + 1}.</strong> ${escapeHtml(step)}</span>
                </li>
            `).join('')}
            </ul>
        ` : ''}
      </div>

      <div class="rf-actions">
        <button class="rf-btn rf-btn-primary" id="rf-copy-btn">
          <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h4.586a1 1 0 01.707.293l4.414 4.414a1 1 0 01.293.707V15a2 2 0 01-2 2h-2M8 7H6a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2v-2"></path>
          </svg>
          Teleport to Notes
        </button>
        <button class="rf-btn rf-btn-secondary" id="rf-share-btn">
          <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"></path>
          </svg>
          Email
        </button>
      </div>

      <div class="rf-toast" id="rf-toast">Copied to Clipboard!</div>
    </div>
  `;

    document.body.appendChild(root);

    // --- Interaction Logic ---
    const fab = document.getElementById('rf-fab');
    const modal = document.getElementById('rf-modal');
    const closeBtn = document.getElementById('rf-close');
    const copyBtn = document.getElementById('rf-copy-btn');
    const shareBtn = document.getElementById('rf-share-btn');
    const toast = document.getElementById('rf-toast');
    const ingredientsList = document.getElementById('rf-ingredients-list');

    // Trigger reflow and show FAB
    fab.offsetHeight;
    setTimeout(() => fab.classList.add('rf-visible'), 100);

    // Open modal
    fab.addEventListener('click', () => {
        fab.classList.remove('rf-visible');
        modal.classList.add('rf-open');
    });

    // Close modal
    const closeModal = () => {
        modal.classList.remove('rf-open');
        fab.classList.add('rf-visible');
    };
    closeBtn.addEventListener('click', closeModal);
    root.addEventListener('click', (e) => {
        if (e.target === root) closeModal();
    });

    // Checkboxes
    ingredientsList.addEventListener('click', (e) => {
        const item = e.target.closest('.rf-list-item');
        if (item) item.classList.toggle('rf-checked');
    });

    // Copy to clipboard
    copyBtn.addEventListener('click', () => {
        const text = `Recipe: ${data.name}\n\nIngredients:\n${data.ingredients.map(i => `- ${i}`).join('\n')}\n\nInstructions:\n${data.instructions.map((s, i) => `${i + 1}. ${s}`).join('\n')}`;
        navigator.clipboard.writeText(text).then(() => {
            toast.classList.add('rf-show');
            setTimeout(() => toast.classList.remove('rf-show'), 2000);
        });
    });

    // Email
    shareBtn.addEventListener('click', () => {
        const subject = encodeURIComponent(`Recipe: ${data.name}`);
        const body = encodeURIComponent(`Ingredients:\n${data.ingredients.join('\n')}\n\nInstructions:\n${data.instructions.join('\n')}`);
        window.location.href = `mailto:?subject=${subject}&body=${body}`;
    });
}

// Escape HTML to prevent XSS
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}


// --- Main Execution ---
let detectionTimer = null;

async function attemptDetection() {
    if (uiCreated) return;

    const data = await findRecipeData();

    // Handle link-only results (show links to user)
    if (data && data.isLinkOnly && data.recipeLinks && data.recipeLinks.length > 0) {
        log('Found recipe links but no direct ingredients. Showing link UI...');
        createLinkUI(data);
        return;
    }

    if (data && data.ingredients && data.ingredients.length >= 2) {
        createUI(data);
    }
}

// Create a simpler UI when we only have links
function createLinkUI(data) {
    if (uiCreated) return;
    uiCreated = true;

    log('Creating link-only UI');

    const root = document.createElement('div');
    root.id = 'rf-root';

    root.innerHTML = `
    <div class="rf-fab" id="rf-fab">
      <svg class="rf-fab-icon" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
      </svg>
      <span class="rf-fab-text">Recipe Found</span>
    </div>

    <div class="rf-modal" id="rf-modal">
      <div class="rf-header">
        <h2 class="rf-title">${escapeHtml(data.name)}</h2>
        <button class="rf-close" id="rf-close">
          <svg width="20" height="20" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>
          </svg>
        </button>
      </div>
      
      <div class="rf-content">
        <div class="rf-section-title">📝 Recipe Links Found</div>
        <p style="color: #aaa; margin-bottom: 16px; font-size: 14px;">
          This video has recipe links in the description. Click to open:
        </p>
        <ul class="rf-list">
          ${data.recipeLinks.map(link => `
            <li class="rf-list-item" style="cursor: pointer;" data-link="${escapeHtml(link)}">
              <svg width="16" height="16" fill="none" stroke="#00FF94" viewBox="0 0 24 24" style="flex-shrink: 0;">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
              </svg>
              <span class="rf-text" style="word-break: break-all;">${escapeHtml(new URL(link).hostname + new URL(link).pathname.substring(0, 30) + '...')}</span>
            </li>
          `).join('')}
        </ul>
      </div>
    </div>
  `;

    document.body.appendChild(root);

    const fab = document.getElementById('rf-fab');
    const modal = document.getElementById('rf-modal');
    const closeBtn = document.getElementById('rf-close');

    fab.offsetHeight;
    setTimeout(() => fab.classList.add('rf-visible'), 100);

    fab.addEventListener('click', () => {
        fab.classList.remove('rf-visible');
        modal.classList.add('rf-open');
    });

    const closeModal = () => {
        modal.classList.remove('rf-open');
        fab.classList.add('rf-visible');
    };

    closeBtn.addEventListener('click', closeModal);
    root.addEventListener('click', (e) => {
        if (e.target === root) closeModal();
    });

    // Handle link clicks
    modal.querySelectorAll('[data-link]').forEach(item => {
        item.addEventListener('click', () => {
            const link = item.getAttribute('data-link');
            window.open(link, '_blank');
        });
    });
}

// Run detection at multiple times to catch dynamically loaded content
function startDetection() {
    // Immediate
    attemptDetection();

    // After 1 second (for fast SPAs)
    setTimeout(attemptDetection, 1000);

    // After 3 seconds (for slow-loading sites)
    setTimeout(attemptDetection, 3000);

    // After 5 seconds (final attempt)
    setTimeout(attemptDetection, 5000);
}

// Start when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startDetection);
} else {
    startDetection();
}

// Watch for dynamic content changes
const observer = new MutationObserver(() => {
    if (uiCreated) {
        observer.disconnect();
        return;
    }

    // Debounce
    clearTimeout(detectionTimer);
    detectionTimer = setTimeout(attemptDetection, 500);
});

// Start observing after a short delay
setTimeout(() => {
    if (!uiCreated && document.body) {
        observer.observe(document.body, { childList: true, subtree: true });
    }
}, 1000);
