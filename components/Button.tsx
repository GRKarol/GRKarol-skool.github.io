import React from 'react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'gold' | 'obsidian' | 'ghost';
  fullWidth?: boolean;
}

export const Button: React.FC<ButtonProps> = ({ 
  children, 
  variant = 'gold', 
  fullWidth = false, 
  className = '',
  ...props 
}) => {
  const baseStyles = "relative px-8 py-4 font-manrope font-semibold tracking-widest text-xs uppercase transition-all duration-300 disabled:opacity-40 disabled:cursor-not-allowed group overflow-hidden";
  
  const variants = {
    gold: "bg-[#D4AF37] text-black hover:bg-[#E5C158] shadow-[0_0_20px_rgba(212,175,55,0.3)]",
    obsidian: "bg-black/40 border border-[#D4AF37]/30 text-[#D4AF37] hover:bg-[#D4AF37]/10 backdrop-blur-md",
    ghost: "bg-transparent text-zinc-500 hover:text-zinc-300"
  };

  const clipStyle = {
    clipPath: "polygon(10px 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%, 0 10px)"
  };

  return (
    <button 
      className={`${baseStyles} ${variants[variant]} ${fullWidth ? 'w-full' : ''} ${className}`}
      style={variant !== 'ghost' ? clipStyle : undefined}
      {...props}
    >
      <span className="relative z-10 flex items-center justify-center gap-2">
        {children}
      </span>
    </button>
  );
};