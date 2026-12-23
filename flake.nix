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
        ELECTRON_SKIP_BINARY_DOWNLOAD = "1";
        packages =
          (with pkgs; [
            nodejs_24
            pnpm
            electron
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
