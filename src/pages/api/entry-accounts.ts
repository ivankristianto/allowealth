import type { APIRoute } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { accountService } from '@/services';
import { getWorkspaceUser } from '@/lib/api-utils';
import { logError } from '@/lib/utils';
import {
  HTML_RENDER_REQUEST_REQUIRED_MESSAGE,
  createRenderHelper,
  isRejectedHtmlRenderRequest,
} from '@/lib/api/renderResponse';
import EntryAccountOptions from '@/components/atoms/EntryAccountOptions.astro';

export const GET: APIRoute = async (context) => {
  const { url } = context;
  const render = createRenderHelper(url, context.request);
  if (isRejectedHtmlRenderRequest(url, context.request) || !render.wantsHtml()) {
    return render.error(HTML_RENDER_REQUEST_REQUIRED_MESSAGE, 403);
  }

  try {
    const auth = getWorkspaceUser(context);
    const currency = url.searchParams.get('currency');
    const live = await accountService.findAll(auth.workspaceId, undefined, context.locals.perf);
    const accounts = [...live].sort(
      (a, b) => Number(b.currency === currency) - Number(a.currency === currency)
    );
    const container = await AstroContainer.create();
    return render.html(
      await container.renderToString(EntryAccountOptions, { props: { accounts } })
    );
  } catch (error) {
    if (error instanceof Error && error.message === 'Unauthorized') {
      return render.error('Unauthorized', 401);
    }
    logError('Error rendering account choices', error);
    return render.error('Failed to load accounts', 500);
  }
};
