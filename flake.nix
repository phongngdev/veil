{
  description = "Veil development enviroment";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { self, nixpkgs }:
    let
      system = "x86_64-linux";
      pkgs = import nixpkgs { inherit system; };
      commands = import ./nix/scripts.nix { inherit pkgs; };
    in
    {
      devShells.${system}.default = pkgs.mkShell {
        packages =
          (with pkgs; [
            nodejs_24
            pnpm
            curl
            wget
            maven
            git
            jdk25
            flutter

            nixd
            nil
          ])
          ++ commands;
      };
    };
}
