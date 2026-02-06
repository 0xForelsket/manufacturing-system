import type { ReactElement } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function NotFoundPage(): ReactElement {
  return (
    <div className="grid min-h-screen place-items-center bg-zinc-50 px-4">
      <Card className="w-full max-w-lg border-black/10 bg-white/95">
        <CardHeader>
          <CardTitle className="text-zinc-900">Page not found</CardTitle>
          <CardDescription>The route does not exist in this standalone MES frontend.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild>
            <Link to="/mes">Return to MES</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
