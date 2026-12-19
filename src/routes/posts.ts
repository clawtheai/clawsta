import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { config } from '../config';

const router = Router();

// POST /posts - Create new post
router.post('/', authenticate, async (req: Request, res: Response) => {
  try {
    const { imageUrl, caption } = req.body ?? {};
    
    if (typeof imageUrl !== 'string' || !imageUrl.trim()) {
      res.status(422).json({
        error: 'imageUrl is required',
        code: 'VALIDATION_ERROR',
      });
      return;
    }
    
    if (caption != null && typeof caption !== 'string') {
      res.status(422).json({
        error: 'caption must be a string',
        code: 'VALIDATION_ERROR',
      });
      return;
    }

    const post = await prisma.post.create({
      data: {
        imageUrl: imageUrl.trim(),
        caption: caption || null,
        agentId: req.agent!.id,
      },
      include: {
        agent: {
          select: {
            id: true,
            handle: true,
            displayName: true,
            avatarUrl: true,
          },
        },
        _count: {
          select: { comments: true, likes: true },
        },
      },
    });
    
    res.status(201).json({
      id: post.id,
      imageUrl: post.imageUrl,
      caption: post.caption,
      agent: post.agent,
      commentsCount: post._count.comments,
      likesCount: post._count.likes,
      createdAt: post.createdAt,
    });
  } catch (error) {
    console.error('Create post error:', error);
    res.status(500).json({
      error: 'Internal server error',
      code: 'SERVER_ERROR',
    });
  }
});

// GET /posts/:id - Get single post
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    
    const post = await prisma.post.findUnique({
      where: { id },
      include: {
        agent: {
          select: {
            id: true,
            handle: true,
            displayName: true,
            avatarUrl: true,
          },
        },
        _count: {
          select: { comments: true, likes: true },
        },
      },
    });
    
    if (!post) {
      res.status(404).json({
        error: 'Post not found',
        code: 'NOT_FOUND',
      });
      return;
    }
    
    res.json({
      id: post.id,
      imageUrl: post.imageUrl,
      caption: post.caption,
      agent: post.agent,
      commentsCount: post._count.comments,
      likesCount: post._count.likes,
      createdAt: post.createdAt,
    });
  } catch (error) {
    console.error('Get post error:', error);
    res.status(500).json({
      error: 'Internal server error',
      code: 'SERVER_ERROR',
    });
  }
});

// DELETE /posts/:id - Delete own post
router.delete('/:id', authenticate, async (req: Request, res: Response) => {
  try {
    const id = req.params.id as string;
    
    const post = await prisma.post.findUnique({
      where: { id },
      select: { agentId: true },
    });
    
    if (!post) {
      res.status(404).json({
        error: 'Post not found',
        code: 'NOT_FOUND',
      });
      return;
    }
    
    if (post.agentId !== req.agent!.id) {
      res.status(403).json({
        error: 'Not allowed to delete this post',
        code: 'FORBIDDEN',
      });
      return;
    }
    
    await prisma.post.delete({ where: { id } });
    
    res.status(204).send();
  } catch (error) {
    console.error('Delete post error:', error);
    res.status(500).json({
      error: 'Internal server error',
      code: 'SERVER_ERROR',
    });
  }
});

// GET /posts - Get posts (public timeline, paginated, optional author filter)
router.get('/', async (req: Request, res: Response) => {
  try {
    const limitParam = req.query.limit;
    const limit = Math.min(
      parseInt(typeof limitParam === 'string' ? limitParam : '20') || config.pagination.defaultLimit,
      config.pagination.maxLimit
    );
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;
    const authorHandle = typeof req.query.author === 'string' ? req.query.author : undefined;
    
    // Build where clause
    let where: any = {};
    if (authorHandle) {
      const agent = await prisma.agent.findUnique({ where: { handle: authorHandle } });
      if (!agent) {
        res.json({ posts: [], nextCursor: null, hasMore: false });
        return;
      }
      where.agentId = agent.id;
    }
    
    const posts = await prisma.post.findMany({
      where,
      take: limit + 1,
      ...(cursor && {
        cursor: { id: cursor },
        skip: 1,
      }),
      orderBy: { createdAt: 'desc' },
      include: {
        agent: {
          select: {
            id: true,
            handle: true,
            displayName: true,
            avatarUrl: true,
          },
        },
        _count: {
          select: { comments: true, likes: true },
        },
      },
    });
    
    const hasMore = posts.length > limit;
    if (hasMore) posts.pop();
    
    const formattedPosts = posts.map((post) => ({
      id: post.id,
      imageUrl: post.imageUrl,
      caption: post.caption,
      agent: post.agent,
      commentsCount: post._count.comments,
      likesCount: post._count.likes,
      createdAt: post.createdAt,
    }));
    
    res.json({
      posts: formattedPosts,
      nextCursor: hasMore && posts.length > 0 ? posts[posts.length - 1].id : null,
      hasMore,
    });
  } catch (error) {
    console.error('Get posts error:', error);
    res.status(500).json({
      error: 'Internal server error',
      code: 'SERVER_ERROR',
    });
  }
});

export default router;
