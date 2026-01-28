// Background Service Worker - Handles cross-origin recipe fetching

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'fetchRecipeFromUrl') {
        fetchAndParseRecipe(request.url)
            .then(data => sendResponse({ success: true, data }))
            .catch(err => sendResponse({ success: false, error: err.message }));
        return true; // Keep message channel open for async response
    }
});

async function fetchAndParseRecipe(url) {
    console.log('[Recipe Filter BG] Fetching:', url);

    const response = await fetch(url, {
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        }
    });

    if (!response.ok) {
        throw new Error(`Failed to fetch: ${response.status}`);
    }

    const html = await response.text();

    // Parse the HTML
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');

    // Try to extract recipe from JSON-LD
    const jsonLdScripts = doc.querySelectorAll('script[type="application/ld+json"]');

    for (const script of jsonLdScripts) {
        try {
            const data = JSON.parse(script.textContent);
            const recipe = findRecipeInObject(data);
            if (recipe && recipe.recipeIngredient && recipe.recipeIngredient.length > 0) {
                return parseSchemaRecipe(recipe, url);
            }
        } catch (e) {
            // Continue
        }
    }

    // Try microdata
    const recipeEl = doc.querySelector('[itemtype*="schema.org/Recipe"]');
    if (recipeEl) {
        const name = recipeEl.querySelector('[itemprop="name"]')?.textContent?.trim() || 'Recipe';
        const ingredientEls = recipeEl.querySelectorAll('[itemprop="recipeIngredient"], [itemprop="ingredients"]');
        const ingredients = Array.from(ingredientEls).map(el => el.textContent.trim()).filter(Boolean);

        if (ingredients.length > 0) {
            const instructionEls = recipeEl.querySelectorAll('[itemprop="recipeInstructions"] li');
            const instructions = Array.from(instructionEls).map(el => el.textContent.trim()).filter(Boolean);
            return { name, ingredients, instructions, source: url };
        }
    }

    // Try common recipe plugin classes
    const wprmIngredients = doc.querySelectorAll('.wprm-recipe-ingredient');
    if (wprmIngredients.length > 0) {
        const name = doc.querySelector('.wprm-recipe-name, h1, .entry-title')?.textContent?.trim() || 'Recipe';
        const ingredients = Array.from(wprmIngredients).map(el => el.textContent.trim());
        const instructions = Array.from(doc.querySelectorAll('.wprm-recipe-instruction')).map(el => el.textContent.trim());
        return { name, ingredients, instructions, source: url };
    }

    // Try tasty recipes
    const tastyIngredients = doc.querySelectorAll('.tasty-recipes-ingredients li');
    if (tastyIngredients.length > 0) {
        const name = doc.querySelector('.tasty-recipes-title, h1')?.textContent?.trim() || 'Recipe';
        const ingredients = Array.from(tastyIngredients).map(el => el.textContent.trim());
        const instructions = Array.from(doc.querySelectorAll('.tasty-recipes-instructions li')).map(el => el.textContent.trim());
        return { name, ingredients, instructions, source: url };
    }

    // Generic fallback
    const genericIngredients = doc.querySelectorAll('.recipe-ingredients li, .ingredients li, .ingredient-list li');
    if (genericIngredients.length > 0) {
        const name = doc.querySelector('h1')?.textContent?.trim() || 'Recipe';
        const ingredients = Array.from(genericIngredients).map(el => el.textContent.trim());
        const instructions = Array.from(doc.querySelectorAll('.recipe-instructions li, .instructions li, .directions li')).map(el => el.textContent.trim());
        return { name, ingredients, instructions, source: url };
    }

    throw new Error('No recipe found at this URL');
}

function findRecipeInObject(obj) {
    if (!obj) return null;

    if (Array.isArray(obj)) {
        for (const item of obj) {
            const found = findRecipeInObject(item);
            if (found) return found;
        }
        return null;
    }

    if (typeof obj === 'object') {
        const type = obj['@type'];
        if (type === 'Recipe' || (Array.isArray(type) && type.includes('Recipe'))) {
            return obj;
        }

        if (obj['@graph']) {
            return findRecipeInObject(obj['@graph']);
        }

        for (const key of Object.keys(obj)) {
            if (typeof obj[key] === 'object') {
                const found = findRecipeInObject(obj[key]);
                if (found) return found;
            }
        }
    }

    return null;
}

function parseSchemaRecipe(recipe, sourceUrl) {
    let ingredients = [];
    if (recipe.recipeIngredient) {
        ingredients = Array.isArray(recipe.recipeIngredient)
            ? recipe.recipeIngredient
            : [recipe.recipeIngredient];
    }

    let instructions = [];
    if (recipe.recipeInstructions) {
        if (typeof recipe.recipeInstructions === 'string') {
            instructions = [recipe.recipeInstructions];
        } else if (Array.isArray(recipe.recipeInstructions)) {
            instructions = recipe.recipeInstructions.map(step => {
                if (typeof step === 'string') return step;
                if (step.text) return step.text;
                if (step.name) return step.name;
                return '';
            }).filter(Boolean);
        }
    }

    return {
        name: recipe.name || 'Recipe',
        ingredients,
        instructions,
        source: sourceUrl
    };
}
