import { useEffect, useState } from "react";
import { useUpgradeResource } from "./useUpgradeResource";

export function useProductCatalogue(data) {
  const [products, setProducts] = useState([]);
  const resource = useUpgradeResource(data.api.products, "Could not load products.");
  useEffect(() => {
    if (resource.value) setProducts(resource.value);
  }, [resource.value]);
  return { products, setProducts, loading: resource.loading };
}
