// Deep populates products with category + store info in list endpoints.
export const productQueryMiddlewares = (req, res, next) => {
  req.populateProduct = () => [
    { path: 'category', select: 'name slug' },
    { path: 'store', select: 'name slug address' },
  ];
  next();
};
